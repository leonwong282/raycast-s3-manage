import { Action, ActionPanel, Clipboard, Form, Icon, Toast, showToast } from "@raycast/api";
import { useEffect, useMemo, useState } from "react";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { createS3Client, getS3Config, joinKey, type S3Config } from "./s3-config";
import { listBuckets, uploadObject } from "./aws";
import { getActiveProfile, profileToS3Config, buildCdnUrl } from "./profiles";
import { resolveNamingPattern, DEFAULT_NAMING_PATTERNS, PATTERN_VARIABLES, type PatternContext } from "./providers";

interface ClipboardPayload {
  kind: "file" | "url" | "text" | "image";
  label: string;
  path?: string;
  url?: string;
  text?: string;
  suggestedName: string;
  contentType?: string;
}

interface FormValues {
  bucket: string;
  prefix?: string;
  objectName: string;
}

export default function UploadClipboardCommand() {
  const [payload, setPayload] = useState<ClipboardPayload | null>(null);
  const [buckets, setBuckets] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string>();
  const [config, setConfig] = useState<S3Config | null>(null);
  const [namingPattern, setNamingPattern] = useState<string>("{name}_{datetime}.{ext}");
  const [objectName, setObjectName] = useState<string>("");

  // Compute resolved name from pattern
  const resolvedName = useMemo(() => {
    if (!payload) return "";
    const context: PatternContext = {
      name: extractBaseName(payload),
      ext: extractExtension(payload),
      type: payload.kind,
      timestamp: Date.now(),
    };
    return resolveNamingPattern(namingPattern, context);
  }, [payload, namingPattern]);

  // Update objectName when resolvedName changes
  useEffect(() => {
    if (resolvedName) {
      setObjectName(resolvedName);
    }
  }, [resolvedName]);

  useEffect(() => {
    async function bootstrap() {
      // Load config from profile or preferences
      let loadedConfig: S3Config;
      const activeProfile = await getActiveProfile();
      if (activeProfile) {
        loadedConfig = profileToS3Config(activeProfile);
        // Use profile's naming pattern if configured
        if (activeProfile.namingPattern) {
          setNamingPattern(activeProfile.namingPattern);
        }
      } else {
        loadedConfig = getS3Config();
      }
      setConfig(loadedConfig);

      // Parse clipboard content
      try {
        const resolvedPayload = await resolveClipboardPayload();
        setPayload(resolvedPayload);
        // Set default pattern based on content type
        if (!activeProfile?.namingPattern) {
          const defaultPattern = DEFAULT_NAMING_PATTERNS[resolvedPayload.kind] ?? "{name}_{datetime}.{ext}";
          setNamingPattern(defaultPattern);
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        setError(message);
        await showToast({ style: Toast.Style.Failure, title: "Clipboard error", message });
      }

      // Load buckets
      try {
        const client = createS3Client(loadedConfig);
        const bucketList = await listBuckets(client);
        const names = bucketList.map((bucket) => bucket.Name).filter((name): name is string => Boolean(name));
        setBuckets(names);
        client.destroy();
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        setError(message);
        await showToast({ style: Toast.Style.Failure, title: "Failed to list buckets", message });
      } finally {
        setIsLoading(false);
      }
    }

    bootstrap();
  }, []);

  async function handleSubmit(values: FormValues) {
    if (!payload || !config) {
      await showToast({ style: Toast.Style.Failure, title: "No clipboard payload" });
      return;
    }
    const toast = await showToast({ style: Toast.Style.Animated, title: "Uploading clipboard" });
    try {
      const client = createS3Client(config);
      const key = joinKey(values.prefix ?? config.defaultPrefix, objectName);
      const body = await buildBody(payload);
      const contentType = payload.contentType ?? inferContentType(payload);
      const result = await uploadObject(client, config, {
        bucket: values.bucket || config.defaultBucket,
        key,
        body,
        contentType,
      });
      toast.style = Toast.Style.Success;
      toast.title = "Upload complete";

      // Show CDN URL if configured
      const activeProfile = await getActiveProfile();
      if (activeProfile?.cdnDomain) {
        const cdnUrl = buildCdnUrl(activeProfile.cdnDomain, result.key);
        toast.message = cdnUrl;
        await Clipboard.copy(cdnUrl);
      } else {
        toast.message = result.url;
        await Clipboard.copy(result.url);
      }

      // Clean up temp file for clipboard images
      if (payload.kind === "image" && payload.path?.includes("raycast-s3-upload")) {
        fs.promises.unlink(payload.path).catch(() => {});
      }

      client.destroy();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      toast.style = Toast.Style.Failure;
      toast.title = "Upload failed";
      toast.message = message;
    }
  }

  const patternHelpText = PATTERN_VARIABLES.map((v) => `${v.var}: ${v.desc}`).join("\n");

  return (
    <Form
      isLoading={isLoading}
      actions={
        <ActionPanel>
          <Action.SubmitForm title="Upload Clipboard" icon={Icon.Upload} onSubmit={handleSubmit} />
        </ActionPanel>
      }
    >
      {error && <Form.Description title="Error" text={error} />}
      {payload ? (
        <Form.Description title="Clipboard" text={`${payload.kind.toUpperCase()}: ${payload.label}`} />
      ) : (
        <Form.Description title="Clipboard" text="Clipboard content could not be parsed." />
      )}
      <Form.Dropdown id="bucket" title="Bucket" defaultValue={config?.defaultBucket} storeValue>
        {config?.defaultBucket && !buckets.includes(config.defaultBucket) && (
          <Form.Dropdown.Item value={config.defaultBucket} title={config.defaultBucket} />
        )}
        {buckets.map((bucket) => (
          <Form.Dropdown.Item key={bucket} value={bucket} title={bucket} />
        ))}
      </Form.Dropdown>
      <Form.TextField id="prefix" title="Prefix" placeholder="uploads/" defaultValue={config?.defaultPrefix ?? ""} />
      <Form.Separator />
      <Form.TextField
        id="namingPattern"
        title="Naming Pattern"
        value={namingPattern}
        onChange={setNamingPattern}
        info={patternHelpText}
      />
      <Form.TextField
        id="objectName"
        title="Object Name"
        placeholder="file.ext"
        value={objectName}
        onChange={setObjectName}
        info="Final filename (edit pattern above to auto-generate)"
      />
    </Form>
  );
}

function extractBaseName(payload: ClipboardPayload): string {
  if (payload.path) {
    const base = path.basename(payload.path);
    const ext = path.extname(base);
    return ext ? base.slice(0, -ext.length) : base;
  }
  if (payload.url) {
    try {
      const urlPath = new URL(payload.url).pathname;
      const base = urlPath.split("/").filter(Boolean).pop() ?? "download";
      const ext = path.extname(base);
      return ext ? base.slice(0, -ext.length) : base;
    } catch {
      return "download";
    }
  }
  return "clipboard";
}

function extractExtension(payload: ClipboardPayload): string {
  if (payload.contentType) {
    const mimeMap: Record<string, string> = {
      "image/png": "png",
      "image/jpeg": "jpg",
      "image/gif": "gif",
      "image/webp": "webp",
      "text/plain": "txt",
      "text/html": "html",
      "application/json": "json",
    };
    return mimeMap[payload.contentType] ?? "bin";
  }
  if (payload.path) {
    const ext = path.extname(payload.path);
    return ext ? ext.slice(1) : "bin";
  }
  if (payload.url) {
    try {
      const urlPath = new URL(payload.url).pathname;
      const ext = path.extname(urlPath);
      return ext ? ext.slice(1) : "bin";
    } catch {
      return "bin";
    }
  }
  if (payload.kind === "text") {
    return "txt";
  }
  return "bin";
}

async function resolveClipboardPayload(): Promise<ClipboardPayload> {
  // First, try to detect image data in clipboard using macOS pbpaste
  const imagePayload = await tryExtractClipboardImage();
  if (imagePayload) {
    return imagePayload;
  }

  // Fall back to Raycast Clipboard API for file/text/URL
  const clipboardContent = await Clipboard.read();

  if (clipboardContent.file) {
    const stats = await fs.promises.stat(clipboardContent.file);
    if (!stats.isFile()) {
      throw new Error("Clipboard file reference is not a file");
    }
    return {
      kind: "file",
      label: path.basename(clipboardContent.file),
      path: clipboardContent.file,
      suggestedName: path.basename(clipboardContent.file),
    };
  }

  const text = clipboardContent.text;
  if (text && isValidUrl(text)) {
    const url = new URL(text.trim());
    const pathname = url.pathname.split("/").filter(Boolean).pop();
    return {
      kind: "url",
      label: url.toString(),
      url: url.toString(),
      suggestedName: pathname ?? `clipboard-${Date.now()}`,
    };
  }

  if (text) {
    return {
      kind: "text",
      label: `${text.slice(0, 42)}${text.length > 42 ? "…" : ""}`,
      text,
      suggestedName: `clipboard-${Date.now()}.txt`,
    };
  }

  throw new Error("Clipboard does not contain text, file, URL, or image data");
}

async function tryExtractClipboardImage(): Promise<ClipboardPayload | null> {
  // Check if clipboard has image data using AppleScript
  try {
    const checkScript = `
      tell application "System Events"
        try
          set theClipboard to the clipboard as «class PNGf»
          return "png"
        on error
          try
            set theClipboard to the clipboard as JPEG picture
            return "jpeg"
          on error
            return "none"
          end try
        end try
      end tell
    `;
    const result = execFileSync("osascript", ["-e", checkScript], { encoding: "utf8" }).trim();

    if (result === "none") {
      return null;
    }

    // Extract image using pngpaste or sips
    const tempDir = path.join(os.tmpdir(), "raycast-s3-upload");
    await fs.promises.mkdir(tempDir, { recursive: true });

    const timestamp = Date.now();
    const extension = result === "jpeg" ? "jpg" : "png";
    const tempFile = path.join(tempDir, `clipboard-${timestamp}.${extension}`);

    // Use osascript to write clipboard image to file
    const saveScript =
      result === "png"
        ? `set theFile to POSIX file "${tempFile}"
         try
           set imageData to the clipboard as «class PNGf»
           set fileRef to open for access theFile with write permission
           write imageData to fileRef
           close access fileRef
           return "success"
         on error errMsg
           return "error: " & errMsg
         end try`
        : `set theFile to POSIX file "${tempFile}"
         try
           set imageData to the clipboard as JPEG picture
           set fileRef to open for access theFile with write permission
           write imageData to fileRef
           close access fileRef
           return "success"
         on error errMsg
           return "error: " & errMsg
         end try`;

    const saveResult = execFileSync("osascript", ["-e", saveScript], { encoding: "utf8" }).trim();

    if (saveResult.startsWith("error:")) {
      console.error("Failed to save clipboard image:", saveResult);
      return null;
    }

    // Verify file was created
    try {
      const stats = await fs.promises.stat(tempFile);
      if (stats.size === 0) {
        await fs.promises.unlink(tempFile);
        return null;
      }
    } catch {
      return null;
    }

    return {
      kind: "image",
      label: `Clipboard Image (${extension.toUpperCase()})`,
      path: tempFile,
      suggestedName: `clipboard-${timestamp}.${extension}`,
      contentType: result === "jpeg" ? "image/jpeg" : "image/png",
    };
  } catch (error) {
    console.error("Error extracting clipboard image:", error);
    return null;
  }
}

async function buildBody(payload: ClipboardPayload): Promise<Buffer | fs.ReadStream | string> {
  if ((payload.kind === "file" || payload.kind === "image") && payload.path) {
    return fs.createReadStream(payload.path);
  }
  if (payload.kind === "url" && payload.url) {
    const response = await fetch(payload.url);
    if (!response.ok) {
      throw new Error(`Failed to fetch ${payload.url}: ${response.statusText}`);
    }
    const arrayBuffer = await response.arrayBuffer();
    return Buffer.from(arrayBuffer);
  }
  if (payload.kind === "text" && payload.text !== undefined) {
    return Buffer.from(payload.text, "utf8");
  }
  throw new Error("Unsupported clipboard payload");
}

function inferContentType(payload: ClipboardPayload): string | undefined {
  if (payload.contentType) {
    return payload.contentType;
  }
  if ((payload.kind === "file" || payload.kind === "image") && payload.path) {
    return undefined; // AWS SDK infers from file extension via mime-types in uploadObject
  }
  if (payload.kind === "url") {
    const extension = path.extname(new URL(payload.url ?? "").pathname);
    if (extension) {
      return undefined;
    }
  }
  if (payload.kind === "text") {
    return "text/plain";
  }
  return undefined;
}

function isValidUrl(value: string) {
  try {
    const url = new URL(value.trim());
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}
