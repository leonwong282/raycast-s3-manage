import { getPreferenceValues } from "@raycast/api";
import { S3Client } from "@aws-sdk/client-s3";
import { defaultProvider, type DefaultProviderInit } from "@aws-sdk/credential-provider-node";

export const DEFAULT_REGION = "us-east-1";
export const DEFAULT_PRESIGNED_URL_EXPIRY = 900;

export type ConflictPolicy = "prompt" | "overwrite" | "skip" | "rename";

export interface ExtensionPreferences {
  awsRegion?: string;
  awsProfile?: string;
  awsAccessKeyId?: string;
  awsSecretAccessKey?: string;
  awsSessionToken?: string;
  defaultBucket?: string;
  defaultPrefix?: string;
  conflictPolicy?: ConflictPolicy;
  presignedUrlExpirySeconds?: number | string;
  customEndpoint?: string;
  forcePathStyle?: boolean;
}

export interface S3Config {
  region: string;
  profileName?: string;
  accessKeyId?: string;
  secretAccessKey?: string;
  sessionToken?: string;
  defaultBucket?: string;
  defaultPrefix?: string;
  conflictPolicy: ConflictPolicy;
  presignedUrlExpirySeconds: number;
  customEndpoint?: string;
  forcePathStyle: boolean;
  cdnDomain?: string;
}

export interface BucketAwareConfig extends S3Config {
  defaultBucket: string;
}

export const IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".gif", ".bmp", ".webp", ".svg", ".tiff"]);

export function getS3Config(): S3Config {
  const preferences = getPreferenceValues<ExtensionPreferences>();
  const region = (preferences.awsRegion?.trim() ?? DEFAULT_REGION) || DEFAULT_REGION;
  const profileName = preferences.awsProfile?.trim() || undefined;
  const accessKeyId = preferences.awsAccessKeyId?.trim() || undefined;
  const secretAccessKey = preferences.awsSecretAccessKey?.trim() || undefined;
  const sessionToken = preferences.awsSessionToken?.trim() || undefined;
  const defaultBucket = preferences.defaultBucket?.trim() || undefined;
  const defaultPrefix = normalizePrefix(preferences.defaultPrefix);
  const conflictPolicy = (preferences.conflictPolicy as ConflictPolicy | undefined) ?? "prompt";
  const expiryInputRaw = preferences.presignedUrlExpirySeconds ?? DEFAULT_PRESIGNED_URL_EXPIRY;
  const expiryNumber = typeof expiryInputRaw === "string" ? Number(expiryInputRaw) : Number(expiryInputRaw);
  const presignedUrlExpirySeconds =
    Number.isFinite(expiryNumber) && expiryNumber > 0 ? expiryNumber : DEFAULT_PRESIGNED_URL_EXPIRY;
  const customEndpoint = normalizeEndpoint(preferences.customEndpoint);
  const hasExplicitPathStyle = Object.prototype.hasOwnProperty.call(preferences, "forcePathStyle");
  const forcePathStyle = hasExplicitPathStyle ? Boolean(preferences.forcePathStyle) : Boolean(customEndpoint);

  return {
    region,
    profileName,
    accessKeyId,
    secretAccessKey,
    sessionToken,
    defaultBucket,
    defaultPrefix,
    conflictPolicy,
    presignedUrlExpirySeconds,
    customEndpoint,
    forcePathStyle,
  };
}

export function normalizePrefix(prefix?: string | null): string | undefined {
  if (!prefix) {
    return undefined;
  }
  const cleaned = prefix.trim().replace(/\\/g, "/").replace(/^\/+/, "");
  if (!cleaned) {
    return undefined;
  }
  return cleaned.endsWith("/") ? cleaned : `${cleaned}/`;
}

export function requireBucket(config: S3Config, overrideBucket?: string): string {
  const bucket = overrideBucket?.trim() || config.defaultBucket;
  if (!bucket) {
    throw new Error(
      "No bucket configured. Please set a default bucket in the extension preferences or provide one explicitly.",
    );
  }
  return bucket;
}

export function createS3Client(config: S3Config): S3Client {
  let credentials;

  if (config.accessKeyId && config.secretAccessKey) {
    // Use explicit credentials (required for R2, MinIO, etc.)
    credentials = {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
      sessionToken: config.sessionToken,
    };
  } else if (config.customEndpoint) {
    // Custom endpoint (non-AWS) requires explicit credentials
    throw new Error(
      "Access Key ID and Secret Access Key are required for S3-compatible services. Please configure credentials in your profile.",
    );
  } else {
    // AWS: use credential chain (profile, env vars, etc.)
    const options: DefaultProviderInit = {};
    if (config.profileName) {
      options.profile = config.profileName;
    }
    credentials = defaultProvider(options);
  }

  return new S3Client({
    region: config.region,
    credentials,
    forcePathStyle: config.forcePathStyle,
    endpoint: config.customEndpoint,
  });
}

export function joinKey(prefix: string | undefined, key: string): string {
  const normalizedPrefix = normalizePrefix(prefix);
  if (!normalizedPrefix) {
    return key.replace(/^\/+/, "");
  }
  const trimmedKey = key.replace(/^\/+/, "");
  return `${normalizedPrefix}${trimmedKey}`;
}

export function parentPrefix(prefix?: string): string | undefined {
  if (!prefix) {
    return undefined;
  }
  const trimmed = prefix.replace(/\/+$/, "");
  const slashIndex = trimmed.lastIndexOf("/");
  if (slashIndex === -1) {
    return undefined;
  }
  return `${trimmed.slice(0, slashIndex)}/`;
}

export function buildS3Uri(bucket: string, key: string): string {
  return `s3://${bucket}/${key}`;
}

export function buildObjectUrl(config: S3Config, bucket: string, key: string): string {
  const encodedKey = key
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
  if (config.customEndpoint) {
    const base = config.customEndpoint.replace(/\/+$/, "");
    if (base.includes("{bucket}")) {
      return `${base.replace("{bucket}", bucket)}/${encodedKey}`;
    }
    if (config.forcePathStyle) {
      return `${base}/${bucket}/${encodedKey}`;
    }
    try {
      const url = new URL(base);
      const pathname = url.pathname && url.pathname !== "/" ? url.pathname.replace(/\/+$/, "") : "";
      const suffix = pathname ? `${pathname}/${encodedKey}` : `/${encodedKey}`;
      return `${url.protocol}//${bucket}.${url.host}${suffix}`;
    } catch {
      return `${base}/${bucket}/${encodedKey}`;
    }
  }

  if (config.forcePathStyle) {
    const host = config.region === DEFAULT_REGION ? "s3.amazonaws.com" : `s3.${config.region}.amazonaws.com`;
    return `https://${host}/${bucket}/${encodedKey}`;
  }
  if (config.region === DEFAULT_REGION) {
    return `https://${bucket}.s3.amazonaws.com/${encodedKey}`;
  }
  return `https://${bucket}.s3.${config.region}.amazonaws.com/${encodedKey}`;
}

function normalizeEndpoint(endpoint?: string | null): string | undefined {
  if (!endpoint) {
    return undefined;
  }
  let value = endpoint.trim();
  if (!value) {
    return undefined;
  }
  if (!/^https?:\/\//i.test(value)) {
    value = `https://${value}`;
  }
  return value.replace(/\/+$/, "");
}

export function isImageKey(key: string): boolean {
  const extension = key.includes(".") ? key.slice(key.lastIndexOf(".")).toLowerCase() : "";
  return IMAGE_EXTENSIONS.has(extension);
}

export interface FriendlyError {
  title: string;
  message: string;
}

export function friendlyError(error: unknown): FriendlyError {
  const raw = error instanceof Error ? error.message : String(error);

  if (raw.includes("Access Key ID and Secret Access Key are required")) {
    return { title: "No credentials configured", message: 'Open "S3 Manage Profiles" to add your access keys.' };
  }
  if (raw.includes("InvalidAccessKeyId") || raw.includes("SignatureDoesNotMatch")) {
    return {
      title: "Invalid credentials",
      message: 'Your access key or secret is incorrect. Check them in "S3 Manage Profiles".',
    };
  }
  if (raw.includes("ExpiredToken") || raw.includes("TokenRefreshRequired")) {
    return {
      title: "Credentials expired",
      message: 'Your session token has expired. Update it in "S3 Manage Profiles".',
    };
  }
  if (raw.includes("NoSuchBucket") || raw.includes("bucket name is not valid")) {
    return {
      title: "Bucket not found",
      message: "This bucket doesn't exist or you don't have access. Check the name in your profile.",
    };
  }
  if (raw.includes("AccessDenied") || raw.includes("Access Denied")) {
    return {
      title: "Access denied",
      message: "You don't have permission for this action. Check your API token's permissions.",
    };
  }
  if (
    raw.includes("ENOTFOUND") ||
    raw.includes("ECONNREFUSED") ||
    raw.includes("getaddrinfo") ||
    raw.includes("NetworkingError")
  ) {
    return {
      title: "Connection failed",
      message: "Could not reach the storage service. Check your endpoint URL and network connection.",
    };
  }
  if (raw.includes("CredentialsProviderError") || raw.includes("Could not load credentials")) {
    return {
      title: "No AWS credentials found",
      message: 'No credentials found. Set up a profile in "S3 Manage Profiles" or configure ~/.aws/credentials.',
    };
  }
  return { title: "Something went wrong", message: raw };
}
