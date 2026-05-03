/**
 * S3-compatible storage provider presets
 */

export interface EndpointPlaceholder {
  name: string;
  label: string;
  placeholder: string;
  description: string;
}

export interface ProviderPreset {
  id: string;
  name: string;
  description: string;
  regionFixed?: string;
  regionEditable: boolean;
  regionOptions?: string[];
  forcePathStyle: boolean;
  endpointTemplate?: string;
  endpointPlaceholders?: EndpointPlaceholder[];
  credentialsHelp?: string;
}

export const AWS_REGIONS = [
  "us-east-1",
  "us-east-2",
  "us-west-1",
  "us-west-2",
  "af-south-1",
  "ap-east-1",
  "ap-south-1",
  "ap-south-2",
  "ap-southeast-1",
  "ap-southeast-2",
  "ap-southeast-3",
  "ap-northeast-1",
  "ap-northeast-2",
  "ap-northeast-3",
  "ca-central-1",
  "eu-central-1",
  "eu-central-2",
  "eu-west-1",
  "eu-west-2",
  "eu-west-3",
  "eu-south-1",
  "eu-south-2",
  "eu-north-1",
  "me-south-1",
  "me-central-1",
  "sa-east-1",
];

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: "aws",
    name: "Amazon S3",
    description: "Amazon Web Services S3 - the original cloud storage service",
    regionEditable: true,
    regionOptions: AWS_REGIONS,
    forcePathStyle: false,
    credentialsHelp: "Create IAM access keys in AWS Console → IAM → Users → Security credentials",
  },
  {
    id: "cloudflare-r2",
    name: "Cloudflare R2",
    description: "Cloudflare R2 Storage - zero egress fees, S3-compatible",
    regionFixed: "auto",
    regionEditable: false,
    forcePathStyle: false,
    endpointTemplate: "https://{accountId}.r2.cloudflarestorage.com",
    endpointPlaceholders: [
      {
        name: "accountId",
        label: "Account ID",
        placeholder: "your-account-id",
        description: "Find in Cloudflare Dashboard → R2 → Overview (32-character hex string)",
      },
    ],
    credentialsHelp: "Create R2 API Token: Cloudflare Dashboard → R2 → Manage R2 API Tokens → Create API Token",
  },
  {
    id: "backblaze-b2",
    name: "Backblaze B2",
    description: "Backblaze B2 Cloud Storage - affordable S3-compatible storage",
    regionEditable: true,
    regionOptions: [
      "us-east-000",
      "us-east-001",
      "us-east-002",
      "us-east-003",
      "us-east-004",
      "us-east-005",
      "us-west-000",
      "us-west-001",
      "us-west-002",
      "us-west-004",
      "eu-central-003",
    ],
    forcePathStyle: false,
    endpointTemplate: "https://s3.{region}.backblazeb2.com",
    credentialsHelp: "Create Application Key: B2 Console → App Keys → Add a New Application Key",
  },
  {
    id: "digitalocean-spaces",
    name: "DigitalOcean Spaces",
    description: "DigitalOcean Spaces - simple object storage with CDN",
    regionEditable: true,
    regionOptions: ["nyc3", "sfo2", "sfo3", "ams3", "sgp1", "fra1", "syd1"],
    forcePathStyle: false,
    endpointTemplate: "https://{region}.digitaloceanspaces.com",
    credentialsHelp: "Create Spaces key: DigitalOcean Console → API → Spaces Keys → Generate New Key",
  },
  {
    id: "wasabi",
    name: "Wasabi",
    description: "Wasabi Hot Cloud Storage - fast, affordable, no egress fees",
    regionEditable: true,
    regionOptions: [
      "us-east-1",
      "us-east-2",
      "us-central-1",
      "us-west-1",
      "ca-central-1",
      "eu-central-1",
      "eu-central-2",
      "eu-west-1",
      "eu-west-2",
      "ap-northeast-1",
      "ap-northeast-2",
      "ap-southeast-1",
      "ap-southeast-2",
    ],
    forcePathStyle: false,
    endpointTemplate: "https://s3.{region}.wasabisys.com",
    credentialsHelp: "Create Access Key: Wasabi Console → Access Keys → Create New Access Key",
  },
  {
    id: "minio",
    name: "MinIO",
    description: "Self-hosted MinIO server - high performance object storage",
    regionEditable: true,
    forcePathStyle: true,
    endpointPlaceholders: [
      {
        name: "endpoint",
        label: "Server URL",
        placeholder: "https://minio.example.com:9000",
        description: "Your MinIO server URL including port",
      },
    ],
    credentialsHelp: "Use MinIO access keys from MinIO Console or mc admin user",
  },
  {
    id: "custom",
    name: "Custom S3-Compatible",
    description: "Any S3-compatible storage service with manual configuration",
    regionEditable: true,
    forcePathStyle: false,
    endpointPlaceholders: [
      {
        name: "endpoint",
        label: "Endpoint URL",
        placeholder: "https://s3.example.com",
        description: "The S3-compatible endpoint URL",
      },
    ],
    credentialsHelp: "Use access keys provided by your storage service",
  },
];

export function getProviderById(id: string): ProviderPreset | undefined {
  return PROVIDER_PRESETS.find((p) => p.id === id);
}

export function buildEndpointFromTemplate(template: string, values: Record<string, string>): string {
  let result = template;
  for (const [key, value] of Object.entries(values)) {
    result = result.replace(new RegExp(`\\{${key}\\}`, "g"), value);
  }
  return result;
}

/**
 * Naming pattern system
 */

export interface PatternContext {
  name: string;
  ext: string;
  type: "file" | "image" | "text" | "url";
  timestamp: number;
}

export const DEFAULT_NAMING_PATTERNS: Record<string, string> = {
  file: "{name}.{ext}",
  image: "img_{datetime}.{ext}",
  text: "text_{datetime}.txt",
  url: "{name}_{timestamp}.{ext}",
};

export const PATTERN_VARIABLES = [
  { var: "{name}", desc: "Original filename (without extension)" },
  { var: "{ext}", desc: "File extension" },
  { var: "{timestamp}", desc: "Unix timestamp" },
  { var: "{date}", desc: "ISO date (YYYY-MM-DD)" },
  { var: "{time}", desc: "Time (HH-mm-ss)" },
  { var: "{datetime}", desc: "Date and time (YYYY-MM-DD_HH-mm-ss)" },
  { var: "{uuid}", desc: "Short UUID (8 characters)" },
  { var: "{random}", desc: "Random string (6 characters)" },
  { var: "{type}", desc: "Content type (file, image, text, url)" },
];

export function resolveNamingPattern(pattern: string, context: PatternContext): string {
  const now = new Date(context.timestamp);
  const dateStr = now.toISOString().split("T")[0];
  const timeStr = now.toTimeString().slice(0, 8).replace(/:/g, "-");

  const replacements: Record<string, string> = {
    "{name}": context.name || "clipboard",
    "{ext}": context.ext || "bin",
    "{timestamp}": String(context.timestamp),
    "{date}": dateStr,
    "{time}": timeStr,
    "{datetime}": `${dateStr}_${timeStr}`,
    "{uuid}": generateShortUuid(),
    "{random}": generateRandomString(6),
    "{type}": context.type,
  };

  let result = pattern;
  for (const [key, value] of Object.entries(replacements)) {
    result = result.replace(new RegExp(key.replace(/[{}]/g, "\\$&"), "g"), value);
  }
  return result;
}

function generateShortUuid(): string {
  return Math.random().toString(36).slice(2, 10);
}

function generateRandomString(length: number): string {
  const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
  let result = "";
  for (let i = 0; i < length; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}
