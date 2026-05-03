# S3 Manage Extension - Requirements v3

## Overview

This document outlines the improvements needed based on user feedback from v2 implementation.

---

## Issue 1: Image Preview Performance & Display

### Problem
- Image preview in S3 Browse Objects command is slow to load
- Large images overflow the detail panel window size
- No loading indicator for image preview
- Images may fail to load silently

### Current Behavior
```tsx
const detailMarkdown = useCallback(
  (bucket: string, key?: string) => {
    if (!key) return undefined;
    if (isImageKey(key)) {
      const url = cdnDomain ? buildCdnUrl(cdnDomain, key) : buildObjectUrl(config, bucket, key);
      return `![${key}](${url})`;  // Direct image embed - no size control
    }
    return undefined;
  },
  [config, cdnDomain],
);
```

### Required Changes

#### 1.1 Add Image Size Constraints
- Use Raycast's markdown image sizing: `![alt](url =WxH)`
- Limit preview to reasonable dimensions (e.g., 400x300 max)
- Maintain aspect ratio

#### 1.2 Lazy Loading Strategy
- Show metadata first, load image on demand
- Add "Preview Image" action instead of auto-loading
- Cache previewed images in memory during session

#### 1.3 Image Preview Options
- Option 1: Show thumbnail only in detail panel
- Option 2: Action to open full image in Quick Look
- Option 3: Generate presigned URL and open in browser

### Implementation

```tsx
// Option A: Constrained markdown image
const detailMarkdown = useCallback(
  (bucket: string, key?: string) => {
    if (!key) return undefined;
    if (isImageKey(key)) {
      const url = cdnDomain ? buildCdnUrl(cdnDomain, key) : buildObjectUrl(config, bucket, key);
      // Constrain to max width of 400px
      return `![${path.basename(key)}](${url} =400x)`;
    }
    return undefined;
  },
  [config, cdnDomain],
);

// Option B: Metadata-only by default with preview action
// Set isShowingDetail to false by default
// Add action to toggle detail or open in Quick Look
```

### Acceptance Criteria
- [ ] Images display within panel boundaries
- [ ] Preview loads within 2 seconds for images under 5MB
- [ ] Large images (>5MB) show thumbnail or "Open in Browser" option
- [ ] Loading state visible while fetching image

---

## Issue 2: Remove Deprecated S3 Configure Command

### Problem
- Old "S3 Configure" command coexists with new "S3 Manage Profiles"
- Creates user confusion about which to use
- Duplicate functionality

### Current State
```json
"commands": [
  {
    "name": "manage-profiles",
    "title": "S3 Manage Profiles",
    "description": "Create, edit, and switch between S3 connection profiles"
  },
  {
    "name": "configure",
    "title": "S3 Configure",  // DEPRECATED - TO BE REMOVED
    "description": "Review current profile and validate connectivity"
  },
  ...
]
```

### Required Changes

#### 2.1 Remove S3 Configure Command
- Delete `src/configure.tsx`
- Remove command entry from `package.json`

#### 2.2 Enhance S3 Manage Profiles
- Add "View Active Profile" detail section at top
- Include connection test functionality in profile list
- Add quick status indicator for active profile

#### 2.3 Remove Legacy Preferences
- Remove fallback preferences from `package.json`
- All configuration now through profiles only
- Keep minimal preferences (if any) for global settings only

### Updated package.json Commands
```json
"commands": [
  {
    "name": "manage-profiles",
    "title": "S3 Manage Profiles",
    "description": "Create, edit, switch profiles and test connections",
    "mode": "view"
  },
  {
    "name": "browse",
    "title": "S3 Browse Objects",
    "description": "List and manage objects inside the configured bucket",
    "mode": "view"
  },
  {
    "name": "upload-clipboard",
    "title": "S3 Upload from Clipboard",
    "description": "Upload clipboard data (images, files, text) into S3",
    "mode": "view"
  },
  {
    "name": "delete-prefix",
    "title": "S3 Delete Prefix",
    "description": "Delete all objects in a folder (prefix)",
    "mode": "view"
  }
]
```

### Preferences to Remove
Remove all S3-specific preferences since profiles handle everything:
- `awsRegion`
- `awsProfile`
- `awsAccessKeyId`
- `awsSecretAccessKey`
- `awsSessionToken`
- `defaultBucket`
- `defaultPrefix`
- `conflictPolicy`
- `presignedUrlExpirySeconds`
- `customEndpoint`
- `forcePathStyle`

### Acceptance Criteria
- [ ] Only "S3 Manage Profiles" appears in command list for configuration
- [ ] Active profile info visible in manage profiles view
- [ ] Test connection available from profile list
- [ ] Legacy preferences removed

---

## Issue 3: S3 Provider Presets & Auto-Configuration

### Problem
- Users must manually configure provider-specific settings
- Cloudflare R2 requires `auto` region but this isn't obvious
- Different providers have different requirements (path style, endpoints, etc.)

### Current Behavior
```tsx
<Form.TextField
  id="region"
  title="Region"
  defaultValue={profile?.region ?? "us-east-1"}
  placeholder="us-east-1"
/>
// No guidance for different providers
```

### Required Changes

#### 3.1 Add Provider Dropdown
Create preset configurations for common S3-compatible providers:

| Provider | Region | Path Style | Endpoint Pattern | Notes |
|----------|--------|------------|------------------|-------|
| AWS S3 | User-selected | No | (default) | Standard AWS |
| Cloudflare R2 | `auto` (fixed) | No | `https://{accountId}.r2.cloudflarestorage.com` | Region must be "auto" |
| MinIO | User-selected | Yes | User-provided | Self-hosted |
| Backblaze B2 | User-selected | No | `https://s3.{region}.backblazeb2.com` | |
| DigitalOcean Spaces | User-selected | No | `https://{region}.digitaloceanspaces.com` | |
| Wasabi | User-selected | No | `https://s3.{region}.wasabisys.com` | |
| Custom | User-selected | User-selected | User-provided | Full manual control |

#### 3.2 Provider Configuration Schema

```typescript
interface ProviderPreset {
  id: string;
  name: string;
  description: string;
  regionFixed?: string;        // Fixed region value (e.g., "auto" for R2)
  regionEditable: boolean;     // Can user edit region?
  regionOptions?: string[];    // Predefined region list
  forcePathStyle: boolean;
  endpointTemplate?: string;   // Template with placeholders
  endpointPlaceholders?: {     // Required placeholder values
    name: string;
    placeholder: string;
    description: string;
  }[];
  credentialsHelp?: string;    // Provider-specific credential guidance
}

const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: "aws",
    name: "Amazon S3",
    description: "Amazon Web Services S3",
    regionEditable: true,
    regionOptions: ["us-east-1", "us-west-2", "eu-west-1", "ap-northeast-1", ...],
    forcePathStyle: false,
    credentialsHelp: "Use IAM access keys from AWS Console"
  },
  {
    id: "cloudflare-r2",
    name: "Cloudflare R2",
    description: "Cloudflare R2 Storage",
    regionFixed: "auto",
    regionEditable: false,
    forcePathStyle: false,
    endpointTemplate: "https://{accountId}.r2.cloudflarestorage.com",
    endpointPlaceholders: [
      { name: "accountId", placeholder: "Account ID", description: "Your Cloudflare Account ID" }
    ],
    credentialsHelp: "Generate R2 API tokens in Cloudflare Dashboard → R2 → Manage R2 API Tokens"
  },
  {
    id: "minio",
    name: "MinIO",
    description: "Self-hosted MinIO server",
    regionEditable: true,
    forcePathStyle: true,
    endpointTemplate: "{endpoint}",
    endpointPlaceholders: [
      { name: "endpoint", placeholder: "https://minio.example.com:9000", description: "Your MinIO server URL" }
    ],
    credentialsHelp: "Use MinIO access keys from MinIO Console"
  },
  // ... more providers
];
```

#### 3.3 Updated Profile Form

```tsx
function ProfileForm({ profile, onSave }: ProfileFormProps) {
  const [provider, setProvider] = useState<string>(profile?.provider ?? "aws");
  const preset = PROVIDER_PRESETS.find(p => p.id === provider);
  
  return (
    <Form ...>
      <Form.Dropdown 
        id="provider" 
        title="Storage Provider"
        value={provider}
        onChange={setProvider}
      >
        {PROVIDER_PRESETS.map(p => (
          <Form.Dropdown.Item key={p.id} value={p.id} title={p.name} />
        ))}
      </Form.Dropdown>
      
      {preset?.description && (
        <Form.Description text={preset.description} />
      )}
      
      {/* Region - conditional based on provider */}
      {preset?.regionFixed ? (
        <Form.Description 
          title="Region" 
          text={`${preset.regionFixed} (fixed for ${preset.name})`} 
        />
      ) : preset?.regionOptions ? (
        <Form.Dropdown id="region" title="Region" defaultValue={profile?.region ?? "us-east-1"}>
          {preset.regionOptions.map(r => (
            <Form.Dropdown.Item key={r} value={r} title={r} />
          ))}
        </Form.Dropdown>
      ) : (
        <Form.TextField id="region" title="Region" ... />
      )}
      
      {/* Endpoint placeholders */}
      {preset?.endpointPlaceholders?.map(placeholder => (
        <Form.TextField
          key={placeholder.name}
          id={placeholder.name}
          title={placeholder.placeholder}
          info={placeholder.description}
        />
      ))}
      
      {/* Credentials help */}
      {preset?.credentialsHelp && (
        <Form.Description title="Credentials Help" text={preset.credentialsHelp} />
      )}
      
      {/* Path style - auto-set but overridable for Custom */}
      {provider === "custom" && (
        <Form.Checkbox id="forcePathStyle" label="Force path-style URLs" ... />
      )}
      
      ...
    </Form>
  );
}
```

#### 3.4 Profile Storage Updates

```typescript
interface S3Profile {
  // ... existing fields
  provider: string;  // NEW: Provider preset ID
  // Region stored but may be auto-set
  // Endpoint may be constructed from template + placeholders
}
```

### Acceptance Criteria
- [ ] Provider dropdown with 6+ presets (AWS, Cloudflare R2, MinIO, Backblaze B2, DigitalOcean Spaces, Wasabi, Custom)
- [ ] Cloudflare R2 auto-sets region to "auto" (non-editable)
- [ ] MinIO auto-enables path-style
- [ ] Endpoint templates with placeholder inputs
- [ ] Provider-specific help text for credentials

---

## Issue 4: Smart Object Naming with Patterns

### Problem
- Current implementation uses basic timestamp names: `clipboard-{timestamp}.{ext}`
- Users want customizable naming patterns
- File names should preserve original name when available
- Naming pattern should be configurable per-profile

### Current Behavior
```tsx
// In resolveClipboardPayload()
suggestedName: `clipboard-${Date.now()}.txt`
suggestedName: `clipboard-${timestamp}.${extension}`
suggestedName: path.basename(clipboardContent.file)  // Only for files
```

### Required Changes

#### 4.1 Naming Pattern System

Support pattern variables:
| Variable | Description | Example |
|----------|-------------|---------|
| `{name}` | Original filename (without extension) | `screenshot` |
| `{ext}` | File extension | `png` |
| `{timestamp}` | Unix timestamp | `1732579200000` |
| `{date}` | ISO date | `2025-11-25` |
| `{time}` | Time (HH-mm-ss) | `14-30-45` |
| `{datetime}` | Date and time | `2025-11-25_14-30-45` |
| `{uuid}` | Short UUID (8 chars) | `a1b2c3d4` |
| `{random}` | Random string (6 chars) | `x7y8z9` |
| `{type}` | Content type | `image`, `text`, `file` |

#### 4.2 Default Patterns by Content Type

```typescript
const DEFAULT_PATTERNS = {
  file: "{name}.{ext}",                           // Preserve original name
  image: "img_{datetime}.{ext}",                  // img_2025-11-25_14-30-45.png
  text: "text_{datetime}.txt",                    // text_2025-11-25_14-30-45.txt
  url: "{name}_{timestamp}.{ext}",                // webpage_1732579200000.html
};
```

#### 4.3 Profile-Level Pattern Configuration

```typescript
interface S3Profile {
  // ... existing fields
  namingPattern?: string;  // Custom pattern, e.g., "{date}/{type}_{name}_{random}.{ext}"
}
```

#### 4.4 Pattern Resolver

```typescript
interface PatternContext {
  name: string;       // Original name or default
  ext: string;        // File extension
  type: "file" | "image" | "text" | "url";
  timestamp: number;
}

function resolvePattern(pattern: string, context: PatternContext): string {
  const now = new Date(context.timestamp);
  const replacements: Record<string, string> = {
    "{name}": context.name || "clipboard",
    "{ext}": context.ext || "bin",
    "{timestamp}": String(context.timestamp),
    "{date}": now.toISOString().split("T")[0],
    "{time}": now.toTimeString().slice(0, 8).replace(/:/g, "-"),
    "{datetime}": `${now.toISOString().split("T")[0]}_${now.toTimeString().slice(0, 8).replace(/:/g, "-")}`,
    "{uuid}": crypto.randomUUID().slice(0, 8),
    "{random}": Math.random().toString(36).slice(2, 8),
    "{type}": context.type,
  };
  
  let result = pattern;
  for (const [key, value] of Object.entries(replacements)) {
    result = result.replace(new RegExp(key.replace(/[{}]/g, "\\$&"), "g"), value);
  }
  return result;
}
```

#### 4.5 Updated Upload Form

```tsx
function UploadClipboardCommand() {
  const [namingPattern, setNamingPattern] = useState<string>("");
  
  // Get pattern from profile or use default
  useEffect(() => {
    async function loadPattern() {
      const profile = await getActiveProfile();
      setNamingPattern(profile?.namingPattern || DEFAULT_PATTERNS[payload?.kind || "file"]);
    }
    loadPattern();
  }, [payload]);
  
  // Preview the resolved name
  const previewName = useMemo(() => {
    if (!payload) return "";
    return resolvePattern(namingPattern, {
      name: extractBaseName(payload),
      ext: extractExtension(payload),
      type: payload.kind,
      timestamp: Date.now(),
    });
  }, [namingPattern, payload]);
  
  return (
    <Form ...>
      ...
      <Form.TextField
        id="namingPattern"
        title="Naming Pattern"
        value={namingPattern}
        onChange={setNamingPattern}
        info="Variables: {name}, {ext}, {date}, {time}, {datetime}, {timestamp}, {uuid}, {random}, {type}"
      />
      <Form.Description 
        title="Preview" 
        text={`Final name: ${previewName}`} 
      />
      ...
    </Form>
  );
}
```

#### 4.6 Profile Form Update

Add naming pattern field to ProfileForm:

```tsx
<Form.TextField
  id="namingPattern"
  title="Naming Pattern"
  defaultValue={profile?.namingPattern ?? "{name}_{datetime}.{ext}"}
  placeholder="{name}_{datetime}.{ext}"
  info="Pattern for uploaded file names. Variables: {name}, {ext}, {date}, {time}, {datetime}, {timestamp}, {uuid}, {random}, {type}"
/>
```

### Acceptance Criteria
- [ ] Pattern-based naming with 8+ variables
- [ ] Real-time preview of resolved name in upload form
- [ ] Profile-level default pattern
- [ ] Original filename preserved when available
- [ ] Pattern editable per-upload

---

## Implementation Priority

1. **Issue 2: Remove S3 Configure** - Quick cleanup, reduces confusion
2. **Issue 3: Provider Presets** - High value for R2 users (common request)
3. **Issue 4: Smart Naming** - Improves usability significantly
4. **Issue 1: Image Preview** - Performance improvement

---

## Files to Modify

| File | Changes |
|------|---------|
| `package.json` | Remove `configure` command, remove legacy preferences |
| `src/configure.tsx` | DELETE |
| `src/manage-profiles.tsx` | Add provider presets, naming pattern, active profile status |
| `src/profiles.ts` | Add `provider` and `namingPattern` fields |
| `src/browse.tsx` | Constrain image size, add preview action |
| `src/upload-clipboard.tsx` | Implement pattern resolver, add pattern input |
| `src/providers.ts` | NEW: Provider presets configuration |

---

## Migration Notes

- Existing profiles without `provider` field default to `"custom"`
- Existing profiles without `namingPattern` use type-based defaults
- Users with legacy preferences will need to create a profile (show migration prompt)
