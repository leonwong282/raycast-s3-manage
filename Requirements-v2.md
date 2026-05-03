# Raycast S3 Manager Extension — Requirements v2

> This document supersedes the original `Requirements.md` and captures enhancements derived from real-world testing feedback.

---

## Executive Summary of Changes

| # | Issue / Request | Resolution |
|---|-----------------|------------|
| 1 | Configure command is read-only; cannot modify settings or add a CDN domain | Provide an in-extension form to edit configuration and add a **Public CDN URL** preference |
| 2 | Clipboard upload fails ("Clipboard content could not be parsed") | Improve clipboard detection (handle raw image data, empty clipboard), provide clear messages |
| 3 | Image preview fails (uses internal S3 URL instead of public CDN) | Use configured CDN URL for previews; prompt user to configure if missing |
| 4 | Delete prefix command requires manual text entry; should list folders | Show a navigable folder list so users can pick a prefix to delete |
| 5 | Only one S3 config supported; need multiple profiles with switching | Introduce **S3 Profiles** concept: save/load/switch between named configurations |

---

## 1. Overview (Updated)

**Purpose:**
Manage Amazon S3 and S3-compatible services (Cloudflare R2, MinIO, etc.) from Raycast with:
- Quick upload from clipboard or files
- Browse, preview, and operate on objects
- Bulk operations on prefixes/folders
- **Multiple saved profiles** for different buckets/accounts
- **Public CDN support** for generating shareable URLs and previewing images

---

## 2. Scope Updates

### Newly In-Scope
1. **Editable Configuration UI** — Modify preferences directly within an extension form (not just Raycast Preferences pane).
2. **CDN Domain** preference — A base URL (e.g., `https://cdn.example.com`) prepended to object keys for public access.
3. **Multi-Profile Support** — Store multiple named S3 configurations; switch active profile via dropdown or command.
4. **Folder Picker for Delete Prefix** — List top-level prefixes so users can select rather than type.
5. **Improved Clipboard Handling** — Detect raw image data, gracefully handle unsupported or empty clipboard.

### Still Out-of-Scope
- Bucket policy / CORS editing
- Cross-account replication

---

## 3. Functional Requirements

### 3.1 Configuration & Profiles

#### 3.1.1 Editable Configuration Form
1. The extension MUST provide a command (or in-detail action) to **edit** the current configuration without leaving Raycast.
2. Editable fields:
   - Region
   - AWS Profile / Access Key / Secret / Session Token
   - Custom Endpoint URL
   - Force Path-Style toggle
   - Default Bucket
   - Default Prefix
   - **Public CDN URL** (new)
   - Conflict Policy
   - Presigned URL Expiry
3. Changes MUST be persisted (via Raycast LocalStorage or secure storage for secrets).
4. After saving, the active S3 client MUST be re-initialized with updated settings.

#### 3.1.2 Public CDN URL
1. A new optional preference `cdnBaseUrl` (e.g., `https://cdn.example.com`).
2. When set, public/shareable URLs are built as `<cdnBaseUrl>/<key>` instead of the S3 endpoint URL.
3. Image previews and "Copy Public URL" actions MUST use this CDN URL if configured.
4. If CDN URL is **not** configured and user attempts to preview or copy public URL, show a toast prompting them to configure it.

#### 3.1.3 Multi-Profile Support
1. The extension MUST support saving multiple named **S3 Profiles**.
2. Each profile stores: name, region, credentials (profile name or static keys), endpoint, path-style, default bucket/prefix, CDN URL.
3. Provide commands/actions:
   - `S3: Switch Profile` — show list of saved profiles; selecting one makes it active.
   - `S3: Save Current as Profile` — save current settings under a new or existing profile name.
   - `S3: Delete Profile` — remove a saved profile.
4. The active profile name SHOULD be visible in the Configure detail view and optionally in list subtitles.
5. Profiles MUST be stored in Raycast LocalStorage (non-secret fields) and secure storage (secrets).

---

### 3.2 Clipboard Upload (Enhanced)

#### 3.2.1 Supported Clipboard Content
The upload command MUST detect and handle:
| Clipboard Type | Behavior |
|----------------|----------|
| **Image data** (PNG/JPEG bytes in pasteboard) | Upload as image object with generated filename |
| **File path(s)** | Upload referenced file(s) |
| **HTTP(S) URL** | Fetch content and upload |
| **Plain text** | Upload as `.txt` object |
| **Empty / Unsupported** | Show descriptive error ("Clipboard is empty" or "Unsupported format") |

#### 3.2.2 Error Messaging
- If clipboard cannot be parsed, display a **specific** reason (empty, binary blob, unsupported MIME) instead of generic failure.
- Suggest next steps (e.g., "Copy an image or file path first").

---

### 3.3 Image Preview (Enhanced)

1. When previewing an image object in the browse list:
   - If `cdnBaseUrl` is configured, build preview URL from CDN.
   - Else if object is public, attempt to use S3 public URL.
   - Else generate a short-lived presigned URL for preview.
2. If preview cannot be generated (e.g., no CDN and presigned URL fails), show a placeholder with an action to "Open in Browser" or "Configure CDN".
3. The detail view MUST clearly indicate which URL source is used (CDN / Presigned / S3 Public).

---

### 3.4 Delete Prefix (Enhanced — Folder Picker)

1. The delete-prefix command MUST first list top-level prefixes (folders) in the selected bucket.
2. Users can navigate into sub-prefixes (like the browse command) and select a folder to delete.
3. After selection:
   - Show object count preview (sample keys).
   - Require typed confirmation matching the selected prefix.
4. Optionally allow switching to manual text entry mode for advanced users.

---

### 3.5 Browse & Actions (Minor Updates)

1. "Copy Public URL" action:
   - Use CDN URL if configured.
   - Else show toast "CDN not configured" and offer to open preferences.
2. "Copy Presigned URL" action remains unchanged.
3. Previews follow §3.3 logic.

---

## 4. UI / Command Updates

### 4.1 New / Modified Commands

| Command | Mode | Description |
|---------|------|-------------|
| `S3: Configure` | view | Display current config; actions to edit, test connection, switch profile |
| `S3: Edit Configuration` | view (form) | **New**: Form to modify active config fields |
| `S3: Switch Profile` | view (list) | **New**: List saved profiles; select to switch |
| `S3: Save Profile` | no-view | **New**: Save current config under a name |
| `S3: Delete Profile` | view (list) | **New**: Select and delete a saved profile |
| `S3: Browse Objects` | view | (unchanged logic, updated preview/CDN handling) |
| `S3: Upload from Clipboard` | view | (improved clipboard detection) |
| `S3: Delete Prefix` | view | **Updated**: Folder picker + manual fallback |

### 4.2 Preferences Schema Additions

```jsonc
{
  "name": "cdnBaseUrl",
  "type": "textfield",
  "title": "Public CDN URL",
  "description": "Base URL for public/CDN access (e.g., https://cdn.example.com). Used for previews and shareable links.",
  "required": false
}
```

(Multi-profile data is stored in LocalStorage, not static preferences.)

---

## 5. Data Model Updates

### 5.1 S3Config (Extended)

```ts
export interface S3Config {
  // existing fields...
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

  // new
  cdnBaseUrl?: string;
}
```

### 5.2 S3Profile (New)

```ts
export interface S3Profile {
  id: string;          // unique identifier (UUID or slug)
  name: string;        // user-friendly label
  config: S3Config;    // full config snapshot
  createdAt: number;
  updatedAt: number;
}
```

### 5.3 Storage

- **Profiles list**: `LocalStorage.getItem("s3-profiles")` → `S3Profile[]`
- **Active profile ID**: `LocalStorage.getItem("s3-active-profile")` → `string`
- **Secrets** (accessKeyId, secretAccessKey, sessionToken per profile): use Raycast `Password` preference type during editing or a secure storage helper.

---

## 6. URL Building Logic (Updated)

```ts
export function buildPublicUrl(config: S3Config, bucket: string, key: string): string {
  const encodedKey = key.split("/").map(encodeURIComponent).join("/");
  if (config.cdnBaseUrl) {
    const base = config.cdnBaseUrl.replace(/\/+$/, "");
    return `${base}/${encodedKey}`;
  }
  // fallback to S3 public URL (existing buildObjectUrl logic)
  return buildObjectUrl(config, bucket, key);
}
```

---

## 7. Error Handling Updates

| Scenario | Current Behavior | Required Behavior |
|----------|------------------|-------------------|
| Empty clipboard | Generic parse error | "Clipboard is empty. Copy an image or file first." |
| Unsupported clipboard MIME | Generic parse error | "Unsupported clipboard content (application/octet-stream). Try copying an image or text." |
| Preview without CDN | Uses S3 URL (may fail if private) | Generate presigned URL or prompt to configure CDN |
| Delete prefix with no folders | Shows empty form | "No folders found in this bucket." |

---

## 8. Acceptance Criteria (Updated)

1. User can **edit** configuration fields within Raycast and changes persist.
2. User can set a **CDN URL** and see it used for previews and "Copy Public URL".
3. User can **save, switch, and delete** multiple S3 profiles.
4. Clipboard upload correctly handles **image data, file paths, URLs, text, and empty clipboard** with clear messaging.
5. Delete prefix command shows a **folder picker**; user selects a prefix instead of typing.
6. All existing acceptance criteria from v1 remain valid.

---

## 9. Migration Notes

- Existing single-config users: On first run after update, current preferences are auto-saved as the "Default" profile.
- No breaking changes to existing preference keys; new keys are additive.

---

## 10. Implementation Roadmap (Suggested)

| Phase | Scope | Est. |
|-------|-------|------|
| 1 | Add `cdnBaseUrl` preference; update URL builders and preview logic | 1 day |
| 2 | Improve clipboard detection (image data, error messages) | 1 day |
| 3 | Folder picker for delete-prefix command | 1 day |
| 4 | Editable configuration form (non-profile) | 1–2 days |
| 5 | Multi-profile storage and switching commands | 2–3 days |
| 6 | Testing, polish, docs | 1 day |

**Total estimate:** 7–9 days

---

## Appendix A: Clipboard Detection Algorithm

```ts
async function resolveClipboard(): Promise<ClipboardPayload> {
  const { text, file, html } = await Clipboard.read();

  // 1. Check for file path
  if (file && (await fileExists(file))) {
    return { kind: "file", path: file, ... };
  }

  // 2. Check for URL in text
  if (text && isHttpUrl(text)) {
    return { kind: "url", url: text, ... };
  }

  // 3. Check for plain text
  if (text && text.trim().length > 0) {
    return { kind: "text", text, ... };
  }

  // 4. Attempt to read raw image data (platform-specific)
  const imageData = await tryReadClipboardImage();
  if (imageData) {
    return { kind: "image", buffer: imageData, ... };
  }

  // 5. Fail with specific message
  throw new ClipboardError(text ? "Unsupported clipboard content" : "Clipboard is empty");
}
```

---

## Appendix B: Folder Picker Wireframe

```
┌─────────────────────────────────────────────┐
│ S3: Delete Prefix                           │
├─────────────────────────────────────────────┤
│ Bucket: [my-bucket ▼]                       │
├─────────────────────────────────────────────┤
│ 📁 images/                            [→]   │
│ 📁 uploads/                           [→]   │
│ 📁 backups/                           [→]   │
│ ─────────────────────────────────────────── │
│ ⌨️  Enter prefix manually...                │
└─────────────────────────────────────────────┤
│ Select a folder to delete all contents.     │
└─────────────────────────────────────────────┘
```

Selecting a folder navigates into it (showing sub-folders) or confirms deletion if at desired level.

---

*End of Requirements v2*
