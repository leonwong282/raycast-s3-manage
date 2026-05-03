import { Action, ActionPanel, Form, Icon, List, Toast, showToast, useNavigation } from "@raycast/api";
import { useCallback, useEffect, useState } from "react";
import { createS3Client, getS3Config, normalizePrefix, type S3Config } from "./s3-config";
import { deleteByPrefix, listBuckets, listObjects } from "./aws";
import { getActiveProfile, profileToS3Config } from "./profiles";

export default function DeletePrefixCommand() {
  const [config, setConfig] = useState<S3Config>(() => getS3Config());
  const [buckets, setBuckets] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedBucket, setSelectedBucket] = useState<string>("");
  const { push } = useNavigation();

  useEffect(() => {
    async function bootstrap() {
      // Load config from profile or preferences
      const activeProfile = await getActiveProfile();
      let loadedConfig: S3Config;
      if (activeProfile) {
        loadedConfig = profileToS3Config(activeProfile);
      } else {
        loadedConfig = getS3Config();
      }
      setConfig(loadedConfig);
      setSelectedBucket(loadedConfig.defaultBucket ?? "");

      const client = createS3Client(loadedConfig);
      try {
        const bucketList = await listBuckets(client);
        const names = bucketList.map((bucket) => bucket.Name).filter((name): name is string => Boolean(name));
        setBuckets(names);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        await showToast({ style: Toast.Style.Failure, title: "Failed to load buckets", message });
      } finally {
        setIsLoading(false);
        client.destroy();
      }
    }
    bootstrap();
  }, []);

  const handleOpenFolderPicker = useCallback(() => {
    if (!selectedBucket) {
      showToast({ style: Toast.Style.Failure, title: "Please select a bucket first" });
      return;
    }
    push(<FolderPicker config={config} bucket={selectedBucket} />);
  }, [selectedBucket, config, push]);

  return (
    <Form
      isLoading={isLoading}
      actions={
        <ActionPanel>
          <Action title="Browse Folders" icon={Icon.Folder} onAction={handleOpenFolderPicker} />
        </ActionPanel>
      }
    >
      <Form.Description text="Select a bucket and browse folders to delete all objects with that prefix." />
      <Form.Dropdown id="bucket" title="Bucket" value={selectedBucket} onChange={setSelectedBucket}>
        {config.defaultBucket && !buckets.includes(config.defaultBucket) && (
          <Form.Dropdown.Item value={config.defaultBucket} title={config.defaultBucket} />
        )}
        {buckets.map((bucket) => (
          <Form.Dropdown.Item key={bucket} value={bucket} title={bucket} />
        ))}
      </Form.Dropdown>
      <Form.Description
        title="Next Step"
        text="After selecting a bucket, press Enter or click 'Browse Folders' to pick a folder to delete."
      />
    </Form>
  );
}

interface FolderPickerProps {
  config: S3Config;
  bucket: string;
  parentPrefix?: string;
}

function FolderPicker({ config, bucket, parentPrefix }: FolderPickerProps) {
  const [folders, setFolders] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const { push, pop } = useNavigation();

  useEffect(() => {
    async function loadFolders() {
      setIsLoading(true);
      const client = createS3Client(config);
      try {
        const result = await listObjects(client, config, {
          bucket,
          prefix: parentPrefix,
          delimiter: "/",
        });
        setFolders(result.prefixes);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        await showToast({ style: Toast.Style.Failure, title: "Failed to load folders", message });
      } finally {
        setIsLoading(false);
        client.destroy();
      }
    }
    loadFolders();
  }, [config, bucket, parentPrefix]);

  return (
    <List isLoading={isLoading} navigationTitle={`Select Folder in ${bucket}`}>
      {parentPrefix && (
        <List.Item
          key="__up__"
          title=".."
          subtitle="Go up"
          icon={Icon.ArrowUp}
          actions={
            <ActionPanel>
              <Action title="Go to Parent" icon={Icon.ArrowUp} onAction={pop} />
            </ActionPanel>
          }
        />
      )}

      {folders.length === 0 && !isLoading && (
        <List.EmptyView
          title="No folders found"
          description={parentPrefix ? "This folder has no subfolders" : "This bucket has no folders"}
        />
      )}

      {folders.map((folder) => {
        const displayName = folder.replace(parentPrefix ?? "", "").replace(/\/$/, "");
        return (
          <List.Item
            key={folder}
            title={displayName}
            subtitle={folder}
            icon={Icon.Folder}
            actions={
              <ActionPanel>
                <Action
                  title="Delete This Folder"
                  icon={Icon.Trash}
                  style={Action.Style.Destructive}
                  onAction={() => push(<DeleteConfirmation config={config} bucket={bucket} prefix={folder} />)}
                />
                <Action
                  title="Browse Subfolders"
                  icon={Icon.ArrowRight}
                  onAction={() => push(<FolderPicker config={config} bucket={bucket} parentPrefix={folder} />)}
                />
              </ActionPanel>
            }
          />
        );
      })}
    </List>
  );
}

interface DeleteConfirmationProps {
  config: S3Config;
  bucket: string;
  prefix: string;
}

function DeleteConfirmation({ config, bucket, prefix }: DeleteConfirmationProps) {
  const [previewKeys, setPreviewKeys] = useState<string[]>([]);
  const [previewCount, setPreviewCount] = useState<number>(0);
  const [isLoading, setIsLoading] = useState(true);
  const [confirmation, setConfirmation] = useState("");
  const { pop } = useNavigation();

  useEffect(() => {
    async function loadPreview() {
      setIsLoading(true);
      const client = createS3Client(config);
      try {
        const result = await listObjects(client, config, {
          bucket,
          prefix: normalizePrefix(prefix),
          pageSize: 50,
          delimiter: undefined,
        });
        setPreviewKeys(
          result.objects
            .map((obj) => obj.Key)
            .filter((key): key is string => Boolean(key))
            .slice(0, 20),
        );
        setPreviewCount(result.objects.length);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        await showToast({ style: Toast.Style.Failure, title: "Failed to preview", message });
      } finally {
        setIsLoading(false);
        client.destroy();
      }
    }
    loadPreview();
  }, [config, bucket, prefix]);

  async function handleDelete() {
    const normalizedPrefix = normalizePrefix(prefix);
    if (!normalizedPrefix) {
      await showToast({ style: Toast.Style.Failure, title: "Prefix is required" });
      return;
    }
    if (confirmation !== prefix && confirmation !== normalizedPrefix) {
      await showToast({ style: Toast.Style.Failure, title: "Confirmation does not match prefix" });
      return;
    }

    const client = createS3Client(config);
    const toast = await showToast({ style: Toast.Style.Animated, title: "Deleting objects" });
    try {
      const result = await deleteByPrefix(client, config, bucket, normalizedPrefix);
      toast.style = Toast.Style.Success;
      toast.title = "Deletion completed";
      toast.message = `${result.deletedCount} object(s) deleted`;
      pop();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      toast.style = Toast.Style.Failure;
      toast.title = "Deletion failed";
      toast.message = message;
    } finally {
      client.destroy();
    }
  }

  return (
    <Form
      isLoading={isLoading}
      navigationTitle="Confirm Deletion"
      actions={
        <ActionPanel>
          <Action.SubmitForm title="Delete All Objects" icon={Icon.Trash} onSubmit={handleDelete} />
        </ActionPanel>
      }
    >
      <Form.Description
        title="⚠️ Warning"
        text={`You are about to delete ALL objects with prefix:\n${prefix}\n\nThis action cannot be undone!`}
      />
      <Form.Description title="Bucket" text={bucket} />
      <Form.Description title="Prefix" text={prefix} />
      {previewKeys.length > 0 && (
        <Form.Description
          title={`Preview (${previewCount}${previewCount >= 50 ? "+" : ""} objects)`}
          text={previewKeys.join("\n")}
        />
      )}
      <Form.TextField
        id="confirmation"
        title="Type Prefix to Confirm"
        placeholder={prefix}
        value={confirmation}
        onChange={setConfirmation}
        info="Type the exact prefix to confirm deletion"
      />
    </Form>
  );
}
