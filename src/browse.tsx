import {
  Action,
  ActionPanel,
  Alert,
  Color,
  Form,
  Icon,
  List,
  Toast,
  confirmAlert,
  copyTextToClipboard,
  showToast,
  useNavigation,
} from "@raycast/api";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { S3Client, _Object } from "@aws-sdk/client-s3";
import os from "node:os";
import path from "node:path";
import { buildObjectUrl, buildS3Uri, createS3Client, getS3Config, isImageKey, parentPrefix } from "./s3-config";
import { createPresignedUrl, deleteObject, downloadObject, listBuckets, listObjects } from "./aws";
import { getActiveProfile, profileToS3Config, buildCdnUrl } from "./profiles";

interface BrowseState {
  isLoading: boolean;
  objects: _Object[];
  prefixes: string[];
  nextToken?: string;
  error?: string;
}

export default function BrowseCommand() {
  const [config, setConfig] = useState<ReturnType<typeof getS3Config> | null>(null);
  const [cdnDomain, setCdnDomain] = useState<string | undefined>();
  const clientRef = useRef<S3Client | null>(null);
  const [buckets, setBuckets] = useState<string[]>([]);
  const [selectedBucket, setSelectedBucket] = useState<string | undefined>();
  const [currentPrefix, setCurrentPrefix] = useState<string | undefined>();
  const [searchText, setSearchText] = useState<string>("");
  const [state, setState] = useState<BrowseState>({ isLoading: true, objects: [], prefixes: [] });

  // Load config from profile first
  useEffect(() => {
    async function init() {
      // Load config from active profile if available, otherwise use preferences
      const activeProfile = await getActiveProfile();
      if (activeProfile) {
        const profileConfig = profileToS3Config(activeProfile);
        setConfig(profileConfig);
        setCdnDomain(activeProfile.cdnDomain);
        if (activeProfile.defaultBucket) {
          setBuckets([activeProfile.defaultBucket]);
          setSelectedBucket(activeProfile.defaultBucket);
        }
        if (activeProfile.defaultPrefix) {
          setCurrentPrefix(activeProfile.defaultPrefix);
        }
      } else {
        // Fallback to preferences if no profile exists
        const prefConfig = getS3Config();
        setConfig(prefConfig);
        if (prefConfig.defaultBucket) {
          setBuckets([prefConfig.defaultBucket]);
          setSelectedBucket(prefConfig.defaultBucket);
        }
        if (prefConfig.defaultPrefix) {
          setCurrentPrefix(prefConfig.defaultPrefix);
        }
      }
    }
    init();
  }, []);

  // Create S3 client only after config is loaded
  useEffect(() => {
    if (!config) return; // Wait for config to load

    let client: S3Client;
    try {
      client = createS3Client(config);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      showToast({ style: Toast.Style.Failure, title: "Configuration error", message });
      setState((prev) => ({ ...prev, isLoading: false, error: message }));
      return;
    }

    clientRef.current = client;

    // Always try to fetch buckets to populate the dropdown
    // If ListBuckets fails (e.g., R2 without permission), we fall back to the default bucket
    fetchBuckets(client).catch((error) => {
      console.error(error);
    });

    return () => {
      client.destroy();
    };
  }, [config]);

  useEffect(() => {
    if (clientRef.current && selectedBucket) {
      loadObjects({ bucket: selectedBucket, prefix: currentPrefix, reset: true });
    }
  }, [selectedBucket, currentPrefix, loadObjects]);

  const fetchBuckets = useCallback(
    async (client: S3Client) => {
      try {
        const response = await listBuckets(client);
        const names = response.map((bucket) => bucket.Name).filter((name): name is string => Boolean(name));
        if (names.length) {
          // Merge fetched buckets with default bucket (avoid duplicates)
          const allBuckets = config?.defaultBucket ? Array.from(new Set([config.defaultBucket, ...names])) : names;
          setBuckets(allBuckets);
          // Show success message if we auto-discovered multiple buckets
          if (allBuckets.length > 1) {
            await showToast({
              style: Toast.Style.Success,
              title: `Found ${allBuckets.length} buckets`,
              message: "Switch buckets using the dropdown at the top",
            });
          }
        }
      } catch (error) {
        // ListBuckets may fail due to permission issues - this is OK if we have a default bucket
        // For providers like Cloudflare R2, ListBuckets often fails with "Access Denied"
        // This is expected and not an error - users can manually add buckets via ⌘+B
        if (selectedBucket || config?.defaultBucket) {
          // Show helpful tip for users who want to add more buckets
          console.info("ListBuckets not available (common for R2/MinIO). Use ⌘+B to add buckets manually.");
          await showToast({
            style: Toast.Style.Success,
            title: "Connected to bucket",
            message: "Press ⌘+B to add more buckets manually",
          });
        } else {
          // No bucket at all - this is a real problem
          const message = error instanceof Error ? error.message : String(error);
          await showToast({
            style: Toast.Style.Failure,
            title: "Cannot list buckets",
            message: `${message}. Set a default bucket in your profile or press ⌘+B to add one.`,
          });
        }
      }
    },
    [config?.defaultBucket, selectedBucket],
  );

  const loadObjects = useCallback(
    async ({ bucket, prefix, reset, token }: { bucket: string; prefix?: string; reset?: boolean; token?: string }) => {
      if (!clientRef.current || !config) {
        return;
      }
      setState((prev) => ({ ...prev, isLoading: true, error: undefined }));
      try {
        const result = await listObjects(clientRef.current, config, {
          bucket,
          prefix,
          continuationToken: reset ? undefined : token,
          delimiter: "/",
        });
        setState((prev) => ({
          ...prev,
          isLoading: false,
          objects: reset ? result.objects : [...prev.objects, ...result.objects],
          prefixes: result.prefixes,
          nextToken: result.nextContinuationToken,
          error: undefined,
        }));
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        setState((prev) => ({ ...prev, isLoading: false, error: message }));

        // Provide helpful error message for common issues
        let errorTitle = "Failed to list objects";
        let errorMessage = message;

        if (message.includes("bucket name is not valid") || message.includes("NoSuchBucket")) {
          errorTitle = "Bucket not found";
          errorMessage = `Bucket "${bucket}" does not exist or you don't have access. Check the bucket name and your credentials.`;
        } else if (message.includes("Access Denied") || message.includes("AccessDenied")) {
          errorTitle = "Access denied";
          errorMessage = `No permission to access bucket "${bucket}". Check your R2 API token permissions.`;
        }

        await showToast({ style: Toast.Style.Failure, title: errorTitle, message: errorMessage });
      }
    },
    [config],
  );

  const filteredObjects = useMemo(() => {
    if (!searchText) {
      return state.objects;
    }
    const query = searchText.toLowerCase();
    return state.objects.filter((obj) => obj.Key?.toLowerCase().includes(query));
  }, [state.objects, searchText]);

  const detailMarkdown = useCallback(
    (bucket: string, key?: string) => {
      if (!key || !config) {
        return undefined;
      }
      if (isImageKey(key)) {
        // Use CDN URL if configured, otherwise fall back to S3 URL
        const baseUrl = cdnDomain ? buildCdnUrl(cdnDomain, key) : buildObjectUrl(config, bucket, key);
        const fileName = key.split("/").pop() ?? key;
        // Constrain image width using Raycast's query parameter syntax
        const separator = baseUrl.includes("?") ? "&" : "?";
        const url = `${baseUrl}${separator}raycast-width=400`;
        return `![${fileName}](${url})`;
      }
      return undefined;
    },
    [config, cdnDomain],
  );

  const handleDelete = useCallback(async (bucket: string, key?: string) => {
    if (!clientRef.current || !key) {
      return;
    }
    const confirmed = await confirmAlert({
      title: "Delete object?",
      message: `This will permanently delete ${key}.`,
      primaryAction: { title: "Delete", style: Alert.ActionStyle.Destructive },
    });
    if (!confirmed) {
      return;
    }
    const toast = await showToast({ style: Toast.Style.Animated, title: "Deleting object" });
    try {
      await deleteObject(clientRef.current, bucket, key);
      setState((prev) => ({
        ...prev,
        objects: prev.objects.filter((obj) => obj.Key !== key),
      }));
      toast.style = Toast.Style.Success;
      toast.title = "Object deleted";
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      toast.style = Toast.Style.Failure;
      toast.title = "Delete failed";
      toast.message = message;
    }
  }, []);

  const handleDownload = useCallback(
    async (bucket: string, key?: string) => {
      if (!clientRef.current || !key || !config) {
        return;
      }
      const toast = await showToast({ style: Toast.Style.Animated, title: "Downloading object" });
      try {
        const outputDir = path.join(os.homedir(), "Downloads", "s3-manage");
        const filePath = await downloadObject(clientRef.current, config, bucket, key, outputDir);
        toast.style = Toast.Style.Success;
        toast.title = "Download complete";
        toast.message = filePath;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        toast.style = Toast.Style.Failure;
        toast.title = "Download failed";
        toast.message = message;
      }
    },
    [config],
  );

  const handleCopyPresignedUrl = useCallback(
    async (bucket: string, key?: string) => {
      if (!clientRef.current || !key || !config) {
        return;
      }
      const toast = await showToast({ style: Toast.Style.Animated, title: "Generating presigned URL" });
      try {
        const url = await createPresignedUrl(clientRef.current, bucket, key, config.presignedUrlExpirySeconds);
        await copyTextToClipboard(url);
        toast.style = Toast.Style.Success;
        toast.title = "Presigned URL copied";
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        toast.style = Toast.Style.Failure;
        toast.title = "Failed to generate URL";
        toast.message = message;
      }
    },
    [config],
  );

  const handleLoadMore = useCallback(() => {
    if (selectedBucket && state.nextToken) {
      loadObjects({ bucket: selectedBucket, prefix: currentPrefix, reset: false, token: state.nextToken });
    }
  }, [selectedBucket, state.nextToken, currentPrefix, loadObjects]);

  const handleAddBucket = useCallback(
    async (bucketName: string) => {
      const trimmed = bucketName.trim();
      if (trimmed && !buckets.includes(trimmed)) {
        setBuckets((prev) => [...prev, trimmed]);
        setSelectedBucket(trimmed);
        setState((prev) => ({ ...prev, objects: [], prefixes: [], nextToken: undefined }));
        await showToast({
          style: Toast.Style.Success,
          title: "Bucket added",
          message: `Now viewing ${trimmed}`,
        });
      } else if (trimmed && buckets.includes(trimmed)) {
        setSelectedBucket(trimmed);
        setState((prev) => ({ ...prev, objects: [], prefixes: [], nextToken: undefined }));
        await showToast({
          style: Toast.Style.Success,
          title: "Switched bucket",
          message: `Now viewing ${trimmed}`,
        });
      }
    },
    [buckets],
  );

  const handleRemoveBucket = useCallback(
    (bucketName: string) => {
      setBuckets((prev) => prev.filter((b) => b !== bucketName));
      if (selectedBucket === bucketName) {
        const remaining = buckets.filter((b) => b !== bucketName);
        setSelectedBucket(remaining[0]);
        setState((prev) => ({ ...prev, objects: [], prefixes: [], nextToken: undefined }));
      }
    },
    [buckets, selectedBucket],
  );

  if (!config) {
    // Still loading config
    return (
      <List isLoading={true} searchText={searchText} onSearchTextChange={setSearchText}>
        <List.EmptyView title="Loading..." />
      </List>
    );
  }

  if (!selectedBucket) {
    return (
      <List searchText={searchText} onSearchTextChange={setSearchText} searchBarPlaceholder="Set a default bucket">
        <List.EmptyView
          title="No bucket configured"
          description="Go to S3 Manage Profiles and set a default bucket, or press ⌘+B to add one now."
          icon={Icon.Tray}
        />
      </List>
    );
  }

  return (
    <List
      isLoading={state.isLoading}
      searchText={searchText}
      onSearchTextChange={setSearchText}
      isShowingDetail
      searchBarPlaceholder="Filter objects (⌘+B to add bucket)"
      searchBarAccessory={
        <List.Dropdown
          tooltip="Bucket (⌘+B to add new)"
          value={selectedBucket}
          onChange={(newBucket) => {
            if (newBucket === "__add_bucket__") {
              // This is handled by the action, ignore dropdown change
              return;
            }
            setSelectedBucket(newBucket);
            setState((prev) => ({ ...prev, objects: [], prefixes: [], nextToken: undefined }));
          }}
        >
          <List.Dropdown.Section title="Buckets">
            {buckets.map((bucket) => (
              <List.Dropdown.Item key={bucket} value={bucket} title={bucket} />
            ))}
          </List.Dropdown.Section>
        </List.Dropdown>
      }
      actions={
        <ActionPanel>
          <Action.Push
            title="Add Bucket"
            icon={Icon.Plus}
            shortcut={{ modifiers: ["cmd"], key: "b" }}
            target={<AddBucketForm onAdd={handleAddBucket} />}
          />
          {buckets.length > 1 && (
            <Action
              title="Remove Current Bucket"
              icon={Icon.Minus}
              shortcut={{ modifiers: ["cmd", "shift"], key: "b" }}
              onAction={() => handleRemoveBucket(selectedBucket)}
            />
          )}
        </ActionPanel>
      }
    >
      {currentPrefix && (
        <List.Item
          key="__up__"
          title=".."
          subtitle="Go up"
          icon={Icon.ArrowUp}
          actions={
            <ActionPanel>
              <Action
                title="Open Parent Prefix"
                icon={Icon.ArrowUp}
                onAction={() => setCurrentPrefix(parentPrefix(currentPrefix))}
              />
              <ActionPanel.Section title="Bucket">
                <Action.Push
                  title="Add Bucket"
                  icon={Icon.Plus}
                  shortcut={{ modifiers: ["cmd"], key: "b" }}
                  target={<AddBucketForm onAdd={handleAddBucket} />}
                />
                {buckets.length > 1 && (
                  <Action
                    title="Remove Current Bucket"
                    icon={Icon.Minus}
                    shortcut={{ modifiers: ["cmd", "shift"], key: "b" }}
                    onAction={() => handleRemoveBucket(selectedBucket)}
                  />
                )}
              </ActionPanel.Section>
            </ActionPanel>
          }
        />
      )}

      {state.prefixes.map((prefix) => (
        <List.Item
          key={prefix}
          title={prefix.replace(currentPrefix ?? "", "")}
          icon={Icon.Folder}
          subtitle="Prefix"
          actions={
            <ActionPanel>
              <Action title="Enter Prefix" icon={Icon.ArrowRight} onAction={() => setCurrentPrefix(prefix)} />
              <ActionPanel.Section title="Bucket">
                <Action.Push
                  title="Add Bucket"
                  icon={Icon.Plus}
                  shortcut={{ modifiers: ["cmd"], key: "b" }}
                  target={<AddBucketForm onAdd={handleAddBucket} />}
                />
                {buckets.length > 1 && (
                  <Action
                    title="Remove Current Bucket"
                    icon={Icon.Minus}
                    shortcut={{ modifiers: ["cmd", "shift"], key: "b" }}
                    onAction={() => handleRemoveBucket(selectedBucket)}
                  />
                )}
              </ActionPanel.Section>
            </ActionPanel>
          }
          detail={<List.Item.Detail markdown={`### Folder\n${prefix}`} />}
        />
      ))}

      {filteredObjects.map((obj) => (
        <List.Item
          key={obj.Key}
          title={obj.Key?.split("/").pop() ?? obj.Key ?? "(unknown)"}
          subtitle={obj.Key}
          icon={isImageKey(obj.Key ?? "") ? Icon.Image : Icon.Document}
          accessories={[{ text: formatSize(obj.Size), icon: Icon.Circle, tooltip: "Size" }]}
          detail={
            <List.Item.Detail
              markdown={detailMarkdown(selectedBucket, obj.Key)}
              metadata={
                <List.Item.Detail.Metadata>
                  <List.Item.Detail.Metadata.Label title="Key" text={obj.Key ?? ""} />
                  <List.Item.Detail.Metadata.Label title="Size" text={formatSize(obj.Size)} />
                  <List.Item.Detail.Metadata.Label title="Last Modified" text={formatDate(obj.LastModified)} />
                  <List.Item.Detail.Metadata.Label
                    title="S3 URI"
                    text={obj.Key ? buildS3Uri(selectedBucket, obj.Key) : ""}
                  />
                  <List.Item.Detail.Metadata.TagList title="Type">
                    <List.Item.Detail.Metadata.TagList.Item
                      text={isImageKey(obj.Key ?? "") ? "Image" : "Object"}
                      color={isImageKey(obj.Key ?? "") ? Color.Green : Color.Blue}
                    />
                  </List.Item.Detail.Metadata.TagList>
                </List.Item.Detail.Metadata>
              }
            />
          }
          actions={
            <ActionPanel>
              <ActionPanel.Section>
                {cdnDomain && obj.Key && (
                  <Action.CopyToClipboard
                    title="Copy CDN URL"
                    content={buildCdnUrl(cdnDomain, obj.Key)}
                    icon={Icon.Globe}
                  />
                )}
                <Action.CopyToClipboard
                  title="Copy HTTPS URL"
                  content={obj.Key && config ? buildObjectUrl(config, selectedBucket, obj.Key) : ""}
                />
                <Action.CopyToClipboard
                  title="Copy S3 URI"
                  content={obj.Key ? buildS3Uri(selectedBucket, obj.Key) : ""}
                />
                <Action
                  title="Download"
                  icon={Icon.Download}
                  onAction={() => handleDownload(selectedBucket, obj.Key)}
                />
                <Action
                  title="Copy Presigned URL"
                  icon={Icon.Link}
                  onAction={() => handleCopyPresignedUrl(selectedBucket, obj.Key)}
                />
              </ActionPanel.Section>
              <ActionPanel.Section title="Bucket">
                <Action.Push
                  title="Add Bucket"
                  icon={Icon.Plus}
                  shortcut={{ modifiers: ["cmd"], key: "b" }}
                  target={<AddBucketForm onAdd={handleAddBucket} />}
                />
                {buckets.length > 1 && (
                  <Action
                    title="Remove Current Bucket"
                    icon={Icon.Minus}
                    shortcut={{ modifiers: ["cmd", "shift"], key: "b" }}
                    onAction={() => handleRemoveBucket(selectedBucket)}
                  />
                )}
              </ActionPanel.Section>
              <ActionPanel.Section>
                <Action
                  title="Delete"
                  icon={Icon.Trash}
                  style={Action.Style.Destructive}
                  onAction={() => handleDelete(selectedBucket, obj.Key)}
                />
              </ActionPanel.Section>
            </ActionPanel>
          }
        />
      ))}

      {state.nextToken && (
        <List.Item
          key="__load_more__"
          title="Load more"
          subtitle="Fetch next page"
          icon={Icon.ArrowDown}
          actions={
            <ActionPanel>
              <Action title="Load More" onAction={handleLoadMore} />
              <ActionPanel.Section title="Bucket">
                <Action.Push
                  title="Add Bucket"
                  icon={Icon.Plus}
                  shortcut={{ modifiers: ["cmd"], key: "b" }}
                  target={<AddBucketForm onAdd={handleAddBucket} />}
                />
              </ActionPanel.Section>
            </ActionPanel>
          }
        />
      )}

      {!state.isLoading && state.objects.length === 0 && state.prefixes.length === 0 && !state.error && (
        <List.EmptyView
          icon={Icon.Box}
          title={currentPrefix ? "No objects in this folder" : "Bucket is empty"}
          description={
            currentPrefix
              ? "This folder doesn't contain any objects yet."
              : `The bucket "${selectedBucket}" is empty. Upload files using S3 Upload from Clipboard.`
          }
          actions={
            <ActionPanel>
              {buckets.length === 1 && (
                <Action.Push
                  title="Add Another Bucket"
                  icon={Icon.Plus}
                  shortcut={{ modifiers: ["cmd"], key: "b" }}
                  target={<AddBucketForm onAdd={handleAddBucket} />}
                />
              )}
            </ActionPanel>
          }
        />
      )}
    </List>
  );
}

function formatSize(size?: number | null) {
  if (!size || size <= 0) {
    return "0 B";
  }
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = size;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  return `${value.toFixed(1)} ${units[unitIndex]}`;
}

function formatDate(date?: Date) {
  if (!date) {
    return "Unknown";
  }
  return date.toLocaleString();
}

interface AddBucketFormProps {
  onAdd: (bucketName: string) => void;
}

function AddBucketForm({ onAdd }: AddBucketFormProps) {
  const { pop } = useNavigation();
  const [nameError, setNameError] = useState<string | undefined>();

  function validateBucketName(name: string): string | undefined {
    if (!name) {
      return "Bucket name is required";
    }
    // S3 bucket naming rules
    if (name.length < 3 || name.length > 63) {
      return "Bucket name must be between 3 and 63 characters";
    }
    if (!/^[a-z0-9][a-z0-9.-]*[a-z0-9]$/.test(name)) {
      return "Bucket name must start and end with lowercase letter or number";
    }
    if (/\.\./.test(name)) {
      return "Bucket name cannot contain consecutive periods";
    }
    if (/\.-|-\./.test(name)) {
      return "Bucket name cannot have period adjacent to hyphen";
    }
    return undefined;
  }

  function handleSubmit(values: { bucketName: string }) {
    const name = values.bucketName.trim();
    const error = validateBucketName(name);
    if (error) {
      setNameError(error);
      showToast({ style: Toast.Style.Failure, title: "Invalid bucket name", message: error });
      return;
    }
    onAdd(name);
    pop();
  }

  return (
    <Form
      navigationTitle="Add Bucket"
      actions={
        <ActionPanel>
          <Action.SubmitForm title="Add Bucket" onSubmit={handleSubmit} />
        </ActionPanel>
      }
    >
      <Form.TextField
        id="bucketName"
        title="Bucket Name"
        placeholder="my-bucket-name"
        error={nameError}
        onChange={() => setNameError(undefined)}
        info="Enter the exact bucket name from your R2/S3 dashboard. Must be 3-63 characters, lowercase letters, numbers, hyphens, and periods only."
      />
      <Form.Description text="💡 Tip: For R2, find bucket names in Cloudflare Dashboard → R2 → Overview" />
    </Form>
  );
}
