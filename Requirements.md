# Raycast S3 Manager Extension — Requirements

## 1. Overview

**Purpose:**
Create a Raycast extension to manage Amazon S3 directly from Raycast. The extension should enable configuration of S3 access, uploading content (especially using clipboard data as a source and prefix), browsing and reviewing objects, previewing images, and performing both per-item and bulk operations (such as deleting all images in a folder/prefix).

**Primary Use Cases:**

- Quickly upload content from the clipboard or local files into S3.
- Browse S3 buckets and prefixes to review stored data.
- Preview images and inspect object metadata.
- Perform actions on individual objects (e.g., copy URL, download, delete).
- Perform bulk operations on a prefix (e.g., delete all images under a prefix/folder).

**Target Users:**

- Developers, DevOps, and content managers who frequently interact with S3 and want a keyboard-driven Raycast workflow.

---

## 2. In-Scope vs Out-of-Scope

### In-Scope (MVP)

- Configuration of S3 access via Raycast preferences / config file.
- Basic AWS auth handling via AWS SDK (env vars, shared credentials, profiles).
- Selecting and managing a default bucket and region.
- Uploading objects to S3 (from clipboard, file picker, or text input).
- Listing objects in a bucket by prefix (folder-like navigation).
- Previewing image objects and basic text-based content.
- Per-item operations (download, copy URL, copy S3 key, delete, generate presigned URL).
- Bulk deletion of objects under a given prefix.
- Search and filter within the current prefix (e.g., by name, extension).

### Out-of-Scope (Initial Version)

- Editing bucket-level settings (lifecycle rules, CORS, bucket policies).
- Advanced role chaining or complex STS workflows beyond default credential chain.
- Complex multi-part upload manager UI (beyond what AWS SDK handles transparently).
- Cross-account S3 replication or synchronization.

---

## 3. Functional Requirements

### 3.1 Configuration and Setup

1. The extension MUST provide a configuration mechanism, stored in Raycast preferences and/or a helper module like `src/s3-config.ts`.
2. The configuration MUST support the following fields:
   - Default AWS profile name (if using shared credentials).
   - Optional Access Key ID / Secret Access Key / Session Token trio for explicit credentials (stored via Raycast secure storage).
   - AWS region (e.g., `us-east-1`).
   - Default bucket name.
   - Optional default prefix ("folder") under the bucket.
   - Conflict policy for uploads (prompt, overwrite, skip, rename).
   - Presigned URL expiry duration (in seconds).
   - Optional custom endpoint URL for AWS-compatible providers (e.g., Cloudflare R2) plus a flag to force path-style requests.
3. The extension SHOULD provide a "Test Connection" / "Validate Config" command or action to verify that the supplied configuration can access S3.
4. Configuration MUST NOT store AWS secrets in plain text; if stored, they must use Raycast secure storage.
5. The extension SHOULD rely primarily on the AWS SDK default credential provider chain (env vars, shared credentials files, profiles, etc.).

### 3.2 Authentication & Authorization

1. The extension MUST use the AWS SDK for authentication to S3.
2. The extension MUST support at least:
   - Environment-based credentials (e.g., `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_SESSION_TOKEN`).
   - Shared credentials file profiles (e.g., `~/.aws/credentials`).
   - Inline credentials supplied via Raycast preferences (access key / secret / session token).
3. The extension SHOULD allow selecting which AWS profile to use via configuration.
4. The extension MUST NOT log or display secrets.
5. Documentation MUST recommend minimum IAM policies required (List/Get/Put/Delete for objects, List/Head for buckets) and encourage least-privilege usage.

### 3.3 Bucket and Prefix Browsing

1. The extension MUST provide a command to browse S3 content (e.g., `S3: Browse Bucket`).
2. The user MUST be able to select a bucket (either from configuration default or from a bucket list, if permissions allow).
3. The user MUST be able to navigate objects by prefix (folder-like navigation using `/` as delimiter).
4. The list view MUST show, for each object:
   - Object key (path within the bucket).
   - Size (human-readable).
   - Last modified date/time.
   - Type indicator (e.g., icon or tag for images, text, binary).
5. The list view SHOULD support incremental loading/pagination for large prefixes.
6. The user SHOULD be able to filter the list by search text (matching object key) and optionally by extension (e.g., `.png`, `.jpg`).

### 3.4 Uploading Objects

1. The extension MUST provide one or more commands to upload content to S3:
   - Upload from clipboard.
   - Upload from file(s) selected via file picker.
   - Upload from raw text (optional but recommended).
2. **Clipboard Upload Behavior:**
   - If the clipboard contains an image: upload as an image object.
   - If the clipboard contains local file path(s): upload file(s) from those paths.
   - If the clipboard contains one or more URLs: fetch the resource and upload content.
   - If the clipboard contains plain text: upload text as an object, with configurable/default filename.
3. The user MUST be able to select:
   - Target bucket (or use default).
   - Target prefix (defaulted from config; can be edited).
4. The extension MUST handle filename collisions based on the configured conflict policy.
5. The extension SHOULD show clear success/failure notifications for uploads, including the resulting S3 key.

### 3.5 Object Preview and Inspection

1. The extension MUST allow previewing images stored in S3.
2. Image previews SHOULD be shown directly in a Raycast detail view when possible (e.g., via URL or embedded image if supported).
3. For non-image content types:
   - For text-based formats (e.g., `.txt`, `.json`, `.csv`, `.md`): show text preview in detail view when size is within a reasonable limit.
   - For binary or large objects: show metadata (size, content type, last modified) and offer actions (download, open in browser).
4. For very large objects or when preview is not possible, the extension MUST degrade gracefully with a message and fallback actions.

### 3.6 Per-Item Operations

For each object listed, the extension MUST provide an action panel with at least:

1. **Copy URL:** Copy the S3 HTTP/HTTPS URL or a presigned URL (depending on config).
2. **Copy S3 Path:** Copy `s3://bucket/key` or `bucket/key` string.
3. **Download:** Download the object to a local directory (e.g., `~/Downloads`), with a success/failure notification.
4. **Delete:** Delete the selected object from S3, with confirmation.
5. **Generate Presigned URL:** Generate and copy a presigned URL with configurable expiry (from config).

The extension MAY also include:

- Open in browser (using the S3 console URL or a public URL if applicable).
- Toggle public-read ACL for an object (only if it is safe and optional).

### 3.7 Bulk Operations by Prefix

1. The extension MUST provide a command to perform bulk deletion by prefix (e.g., `S3: Delete Prefix`).
2. The user MUST be able to specify:
   - Bucket.
   - Prefix (folder) to operate on.
3. Before deletion, the extension MUST:
   - Show the number of objects matched (or an estimate if listing all is expensive).
   - Optionally show a subset/sample of affected keys.
4. The extension MUST ask for explicit confirmation before deleting, preferably requiring the user to re-type the bucket or prefix name for safety.
5. Bulk deletion MUST be done in batches/chunks to handle large prefixes and avoid timeouts.
6. The extension MUST handle and report partial failures (e.g., if some objects cannot be deleted due to permissions).

### 3.8 Search and Filter

1. The extension SHOULD allow searching within the currently selected bucket/prefix by object key substring.
2. The extension MAY allow additional filters by:
   - File extension.
   - Date range (created/modified).
   - Size range (optional, nice-to-have).

---

## 4. Raycast UI & Commands

### 4.1 Commands

The extension SHOULD expose the following Raycast commands (names subject to refinement):

1. `S3: Configure`
   - Manage configuration (profile, region, default bucket/prefix, conflict policy, presigned URL expiry).
   - Test connection/auth.

2. `S3: Browse Bucket`
   - Select profile/bucket and list prefixes/objects.
   - Navigate by prefix and preview items.

3. `S3: Upload from Clipboard`
   - Read clipboard content.
   - Decide content type (image, file path, URL, text) and upload accordingly.
   - Allow editing target bucket/prefix and filename before upload.

4. `S3: Upload File(s)`
   - Select file(s) via file picker.
   - Choose bucket/prefix and upload.

5. `S3: Delete Prefix`
   - Prompt for bucket and prefix.
   - Present confirmation (with object count and sample keys).
   - Perform bulk delete.

6. (Optional) `S3: Generate Presigned URL`
   - Select an object and generate a presigned URL copied to clipboard.

### 4.2 Raycast Components

1. **List View**
   - Display objects and prefixes (folders) with icons, titles, and subtitles.
   - Support search bar for filtering.
   - Show metadata in subtitle/accessory text (size, date, type).

2. **Detail View**
   - For image objects: show image preview.
   - For text objects: render text, possibly with syntax highlighting for JSON.
   - For other objects: show metadata and available actions.

3. **Action Panel**
   - Contextual actions for each item (copy URL, copy key, download, delete, generate presigned URL, open in browser, etc.).

4. **Forms**
   - Configuration forms for AWS profile, region, default bucket/prefix, and advanced settings.
   - Upload forms for specifying target bucket/prefix and filename.
   - Confirmation dialogs for destructive actions.

---

## 5. Data Model & Configuration Schema

### 5.1 Configuration Interface (Conceptual)

A conceptual TS interface (to be implemented, e.g., in `src/s3-config.ts`):

```ts
export interface S3Config {
  profileName?: string; // AWS profile from shared credentials
  region: string;
  defaultBucket?: string;
  defaultPrefix?: string;
  conflictPolicy: "prompt" | "overwrite" | "skip" | "rename";
  presignedUrlExpirySeconds: number;
}
```

This interface can be extended with additional fields as needed (e.g., flags for public URLs, advanced upload options).

### 5.2 Helper Functions (Conceptual)

- `getS3Config()`: Read configuration from Raycast preferences or a local config storage.
- `validateS3Config(config: S3Config)`: Ensure required fields are present and consistent.
- `getS3Client(config: S3Config)`: Return an initialized AWS SDK S3 client using the resolved credentials and region.

---

## 6. Security Requirements

1. The extension MUST use HTTPS for all communication with S3.
2. Credentials MUST be handled only through AWS SDK or Raycast secure storage.
3. No secrets MUST be written to logs or error messages.
4. The README MUST recommend least-privilege IAM policies and warn about the risks of overly broad access.
5. Bulk delete and other destructive operations MUST require explicit user confirmation.

---

## 7. Error Handling & Edge Cases

1. Network or credential errors SHOULD produce actionable error messages (e.g., "Access denied: check IAM policy or credentials").
2. Timeouts or rate limits SHOULD be handled with retries and/or clear messaging to the user.
3. For very large prefixes, listing and deletions SHOULD be chunked and show progress where possible.
4. If clipboard content is unsupported (e.g., unknown binary format), the extension MUST show a clear error and suggest supported input types.
5. If a prefix or bucket does not exist or is inaccessible, the extension MUST show an appropriate error, not crash.

---

## 8. Non-Functional Requirements

1. **Performance:**
   - Initial listing of objects for moderate prefixes (up to a few thousand keys) SHOULD feel responsive, using incremental loading.
   - Uploads SHOULD provide feedback quickly and should not block Raycast UI unnecessarily.

2. **Reliability:**
   - All operations SHOULD be idempotent or gracefully handle retries (e.g., deleting an already-deleted key should not be treated as a hard error).

3. **Usability:**
   - The extension SHOULD be fully keyboard-accessible.
   - Common actions (upload, delete, copy URL) SHOULD have convenient keyboard shortcuts.

4. **Privacy:**
   - No tracking or telemetry by default.
   - Any optional logging SHOULD be local-only and minimal, and OFF by default.

---

## 9. Testing & Quality Assurance

1. **Unit Tests:**
   - Configuration parsing and validation.
   - Prefix/key handling utilities.
   - URL generation and conflict policies.

2. **Integration/End-to-End Tests (where feasible):**
   - Listing bucket contents via mocked or test S3.
   - Uploading objects (clipboard/text/file) using mock S3 or a test bucket.
   - Deleting objects and prefixes.

3. **Manual QA Checklist:**
   - Configure extension with a valid AWS profile and test connection.
   - Browse a bucket and navigate prefixes.
   - Upload from clipboard (image, text, local file path, URL) and verify objects appear in S3.
   - Preview images and text; verify behavior on large or unsupported files.
   - Delete a single object and verify confirmation, success, and that item is removed.
   - Perform bulk delete by prefix in a test bucket; verify that all matching objects are removed.
   - Check behavior when credentials are invalid or insufficient.

---

## 10. Roadmap (High-Level)

1. **Milestone 1: Core Configuration & Browsing**
   - Implement `S3: Configure` and `S3: Browse Bucket`.
   - Basic listing and prefix navigation.

2. **Milestone 2: Upload from Clipboard & Files**
   - Implement `S3: Upload from Clipboard` and `S3: Upload File(s)`.
   - Handle conflict policies and feedback.

3. **Milestone 3: Preview & Per-Item Actions**
   - Implement image/text preview in detail view.
   - Implement per-item actions (copy URL/path, download, delete, presigned URL).

4. **Milestone 4: Bulk Operations**
   - Implement `S3: Delete Prefix` with confirmation, batching, and progress reporting.

5. **Milestone 5: Polish & Tests**
   - Add tests, improve error messages, update README and examples.

---

## 11. Acceptance Criteria (Summary)

- User can configure S3 access (profile/region/default bucket) and validate it.
- User can browse a bucket by prefix and see object metadata.
- User can upload content from the clipboard/file picker into a chosen bucket/prefix.
- User can preview image and text objects.
- User can perform per-object actions (copy URL, download, delete, presigned URL).
- User can delete all objects under a given prefix with clear confirmation.
- All secrets are handled securely, and destructive actions have safeguards.
