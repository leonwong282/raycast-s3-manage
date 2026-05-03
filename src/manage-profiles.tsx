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
  showToast,
  useNavigation,
} from "@raycast/api";
import { useCallback, useEffect, useState } from "react";
import {
  type ProfileInput,
  type S3Profile,
  createProfile,
  deleteProfile,
  duplicateProfile,
  getActiveProfileId,
  getProfiles,
  profileToS3Config,
  setActiveProfileId,
  updateProfile,
} from "./profiles";
import { createS3Client } from "./s3-config";
import { headBucket, listBuckets } from "./aws";
import { PROVIDER_PRESETS, getProviderById, buildEndpointFromTemplate, PATTERN_VARIABLES } from "./providers";

export default function ManageProfilesCommand() {
  const [profiles, setProfiles] = useState<S3Profile[]>([]);
  const [activeId, setActiveId] = useState<string | undefined>();
  const [isLoading, setIsLoading] = useState(true);
  const { push } = useNavigation();

  const loadProfiles = useCallback(async () => {
    setIsLoading(true);
    const [profileList, activeProfileId] = await Promise.all([getProfiles(), getActiveProfileId()]);
    setProfiles(profileList);
    setActiveId(activeProfileId);
    setIsLoading(false);
  }, []);

  useEffect(() => {
    loadProfiles();
  }, [loadProfiles]);

  const handleSetActive = useCallback(
    async (profile: S3Profile) => {
      await setActiveProfileId(profile.id);
      setActiveId(profile.id);
      await showToast({ style: Toast.Style.Success, title: `Switched to ${profile.name}` });
    },
    [loadProfiles],
  );

  const handleDelete = useCallback(
    async (profile: S3Profile) => {
      const confirmed = await confirmAlert({
        title: "Delete Profile?",
        message: `This will permanently delete the profile "${profile.name}".`,
        primaryAction: { title: "Delete", style: Alert.ActionStyle.Destructive },
      });
      if (!confirmed) return;

      await deleteProfile(profile.id);
      await showToast({ style: Toast.Style.Success, title: "Profile deleted" });
      await loadProfiles();
    },
    [loadProfiles],
  );

  const handleDuplicate = useCallback(
    async (profile: S3Profile) => {
      await duplicateProfile(profile.id, `${profile.name} (Copy)`);
      await showToast({ style: Toast.Style.Success, title: "Profile duplicated" });
      await loadProfiles();
    },
    [loadProfiles],
  );

  const handleTestConnection = useCallback(async (profile: S3Profile) => {
    const toast = await showToast({ style: Toast.Style.Animated, title: "Testing connection..." });
    const config = profileToS3Config(profile);
    const client = createS3Client(config);
    try {
      if (profile.defaultBucket) {
        await headBucket(client, profile.defaultBucket);
        toast.style = Toast.Style.Success;
        toast.title = `Connected to ${profile.defaultBucket}`;
      } else {
        const buckets = await listBuckets(client);
        toast.style = Toast.Style.Success;
        toast.title = `Connected! Found ${buckets.length} bucket(s)`;
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      toast.style = Toast.Style.Failure;
      toast.title = "Connection failed";
      toast.message = message;
    } finally {
      client.destroy();
    }
  }, []);

  return (
    <List isLoading={isLoading} searchBarPlaceholder="Search profiles...">
      <List.EmptyView
        title="No Profiles"
        description="Create a profile to get started"
        actions={
          <ActionPanel>
            <Action
              title="Create Profile"
              icon={Icon.Plus}
              onAction={() => push(<ProfileForm onSave={loadProfiles} />)}
            />
          </ActionPanel>
        }
      />
      {profiles.map((profile) => (
        <List.Item
          key={profile.id}
          title={profile.name}
          subtitle={profile.defaultBucket ?? "No bucket"}
          icon={profile.id === activeId ? { source: Icon.CheckCircle, tintColor: Color.Green } : Icon.Circle}
          accessories={[
            { text: getProviderById(profile.provider ?? "custom")?.name ?? "Custom" },
            { text: profile.region },
          ]}
          actions={
            <ActionPanel>
              <ActionPanel.Section title="Profile Actions">
                <Action title="Set as Active" icon={Icon.CheckCircle} onAction={() => handleSetActive(profile)} />
                <Action
                  title="Edit Profile"
                  icon={Icon.Pencil}
                  onAction={() => push(<ProfileForm profile={profile} onSave={loadProfiles} />)}
                />
                <Action title="Test Connection" icon={Icon.Bolt} onAction={() => handleTestConnection(profile)} />
              </ActionPanel.Section>
              <ActionPanel.Section>
                <Action title="Duplicate" icon={Icon.CopyClipboard} onAction={() => handleDuplicate(profile)} />
                <Action
                  title="Delete"
                  icon={Icon.Trash}
                  style={Action.Style.Destructive}
                  onAction={() => handleDelete(profile)}
                />
              </ActionPanel.Section>
              <ActionPanel.Section>
                <Action
                  title="Create New Profile"
                  icon={Icon.Plus}
                  shortcut={{ modifiers: ["cmd"], key: "n" }}
                  onAction={() => push(<ProfileForm onSave={loadProfiles} />)}
                />
              </ActionPanel.Section>
            </ActionPanel>
          }
        />
      ))}
    </List>
  );
}

interface ProfileFormProps {
  profile?: S3Profile;
  onSave: () => Promise<void>;
}

function ProfileForm({ profile, onSave }: ProfileFormProps) {
  const { pop } = useNavigation();
  const [isLoading, setIsLoading] = useState(false);
  const [provider, setProvider] = useState<string>(profile?.provider ?? "aws");
  const [endpointValues, setEndpointValues] = useState<Record<string, string>>(
    profile?.endpointPlaceholderValues ?? {},
  );

  const preset = getProviderById(provider);

  // Initialize endpoint values from existing profile (for backwards compatibility)
  useEffect(() => {
    // If we have saved placeholder values, use them
    if (profile?.endpointPlaceholderValues && Object.keys(profile.endpointPlaceholderValues).length > 0) {
      setEndpointValues(profile.endpointPlaceholderValues);
      return;
    }

    // Otherwise, try to extract from endpoint URL (backwards compatibility)
    if (profile?.customEndpoint && preset?.endpointPlaceholders) {
      const values: Record<string, string> = {};
      for (const placeholder of preset.endpointPlaceholders) {
        if (placeholder.name === "endpoint") {
          values[placeholder.name] = profile.customEndpoint;
        } else if (placeholder.name === "accountId" && profile.customEndpoint) {
          // Extract account ID from R2 endpoint
          const match = profile.customEndpoint.match(/https?:\/\/([^.]+)\.r2\.cloudflarestorage\.com/);
          if (match) {
            values.accountId = match[1];
          }
        }
      }
      if (Object.keys(values).length > 0) {
        setEndpointValues(values);
      }
    }
  }, [profile, preset]);

  async function handleSubmit(values: Record<string, string | boolean | undefined>) {
    setIsLoading(true);
    const toast = await showToast({ style: Toast.Style.Animated, title: profile ? "Updating..." : "Creating..." });

    // Validate credentials for non-AWS providers
    const accessKeyId = (values.accessKeyId as string) || undefined;
    const secretAccessKey = (values.secretAccessKey as string) || undefined;
    const isNonAws = provider !== "aws";

    if (isNonAws && (!accessKeyId || !secretAccessKey)) {
      toast.style = Toast.Style.Failure;
      toast.title = "Credentials required";
      toast.message = `${preset?.name ?? "This provider"} requires Access Key ID and Secret Access Key.`;
      setIsLoading(false);
      return;
    }

    // Build endpoint from template if applicable
    let customEndpoint = (values.customEndpoint as string) || undefined;
    const endpointPlaceholderValues: Record<string, string> = {};

    if (preset?.endpointTemplate && !customEndpoint) {
      const templateValues: Record<string, string> = {};
      for (const placeholder of preset.endpointPlaceholders || []) {
        const value = values[placeholder.name] as string;
        if (value) {
          templateValues[placeholder.name] = value;
          endpointPlaceholderValues[placeholder.name] = value; // Save for later
          if (placeholder.name === "region") {
            templateValues.region = value;
          }
        }
      }
      // Add region to template values
      const regionValue = preset.regionFixed || (values.region as string) || "us-east-1";
      templateValues.region = regionValue;

      if (Object.keys(templateValues).length > 0) {
        customEndpoint = buildEndpointFromTemplate(preset.endpointTemplate, templateValues);
      }
    }

    const input: ProfileInput = {
      name: (values.name as string) || "Unnamed Profile",
      provider: provider,
      region: preset?.regionFixed || (values.region as string) || "us-east-1",
      accessKeyId: (values.accessKeyId as string) || undefined,
      secretAccessKey: (values.secretAccessKey as string) || undefined,
      sessionToken: (values.sessionToken as string) || undefined,
      awsProfile: (values.awsProfile as string) || undefined,
      defaultBucket: (values.defaultBucket as string) || undefined,
      defaultPrefix: (values.defaultPrefix as string) || undefined,
      customEndpoint: customEndpoint,
      endpointPlaceholderValues:
        Object.keys(endpointPlaceholderValues).length > 0 ? endpointPlaceholderValues : undefined,
      forcePathStyle: preset?.forcePathStyle ?? values.forcePathStyle === true,
      cdnDomain: (values.cdnDomain as string) || undefined,
      presignedUrlExpirySeconds: parseInt((values.presignedUrlExpirySeconds as string) || "900", 10) || 900,
      conflictPolicy: (values.conflictPolicy as ProfileInput["conflictPolicy"]) || "prompt",
      namingPattern: (values.namingPattern as string) || undefined,
    };

    try {
      if (profile) {
        await updateProfile(profile.id, input);
        toast.title = "Profile updated";
      } else {
        await createProfile(input);
        toast.title = "Profile created";
      }
      toast.style = Toast.Style.Success;
      await onSave();
      pop();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      toast.style = Toast.Style.Failure;
      toast.title = "Failed to save";
      toast.message = message;
    } finally {
      setIsLoading(false);
    }
  }

  const patternHelpText = PATTERN_VARIABLES.map((v) => `${v.var}: ${v.desc}`).join("\n");

  return (
    <Form
      isLoading={isLoading}
      navigationTitle={profile ? `Edit ${profile.name}` : "Create Profile"}
      actions={
        <ActionPanel>
          <Action.SubmitForm title={profile ? "Update Profile" : "Create Profile"} onSubmit={handleSubmit} />
        </ActionPanel>
      }
    >
      <Form.TextField id="name" title="Profile Name" defaultValue={profile?.name ?? ""} placeholder="My S3 Profile" />

      <Form.Separator />
      <Form.Description
        title="Storage Provider"
        text="Select your S3-compatible storage provider for auto-configuration."
      />

      <Form.Dropdown id="provider" title="Provider" value={provider} onChange={setProvider}>
        {PROVIDER_PRESETS.map((p) => (
          <Form.Dropdown.Item key={p.id} value={p.id} title={p.name} />
        ))}
      </Form.Dropdown>

      {preset?.description && <Form.Description text={preset.description} />}

      <Form.Separator />
      <Form.Description title="Connection" text="Configure how to connect to your storage." />

      {/* Region - conditional based on provider */}
      {preset?.regionFixed ? (
        <Form.Description title="Region" text={`${preset.regionFixed} (auto-configured for ${preset.name})`} />
      ) : preset?.regionOptions ? (
        <Form.Dropdown id="region" title="Region" defaultValue={profile?.region ?? "us-east-1"}>
          {preset.regionOptions.map((r) => (
            <Form.Dropdown.Item key={r} value={r} title={r} />
          ))}
        </Form.Dropdown>
      ) : (
        <Form.TextField
          id="region"
          title="Region"
          defaultValue={profile?.region ?? "us-east-1"}
          placeholder="us-east-1"
        />
      )}

      {/* Endpoint placeholders from provider preset */}
      {preset?.endpointPlaceholders?.map((placeholder) => (
        <Form.TextField
          key={placeholder.name}
          id={placeholder.name}
          title={placeholder.label}
          value={endpointValues[placeholder.name] ?? ""}
          onChange={(newValue) => setEndpointValues((prev) => ({ ...prev, [placeholder.name]: newValue }))}
          placeholder={placeholder.placeholder}
          info={placeholder.description}
        />
      ))}

      {/* Show custom endpoint field only for providers without template */}
      {!preset?.endpointTemplate && provider !== "aws" && (
        <Form.TextField
          id="customEndpoint"
          title="Custom Endpoint"
          defaultValue={profile?.customEndpoint ?? ""}
          placeholder="https://s3.example.com"
          info="S3-compatible endpoint URL"
        />
      )}

      {/* Path style - only show for custom provider */}
      {provider === "custom" && (
        <Form.Checkbox
          id="forcePathStyle"
          label="Force path-style URLs"
          defaultValue={profile?.forcePathStyle ?? false}
          info="Required for some S3-compatible providers"
        />
      )}

      {preset?.forcePathStyle && <Form.Description text={`ℹ️ Path-style URLs are auto-enabled for ${preset.name}`} />}

      <Form.Separator />
      <Form.Description
        title="Credentials"
        text={
          preset?.credentialsHelp ??
          (provider !== "aws"
            ? "⚠️ Access Key ID and Secret Access Key are REQUIRED for this provider."
            : "Enter your access credentials.")
        }
      />

      {/* Only show AWS Profile field for AWS provider */}
      {provider === "aws" && (
        <Form.TextField
          id="awsProfile"
          title="AWS Profile"
          defaultValue={profile?.awsProfile ?? ""}
          placeholder="default"
          info="Name from ~/.aws/credentials (leave blank to use access keys)"
        />
      )}
      <Form.TextField
        id="accessKeyId"
        title={provider !== "aws" ? "Access Key ID *" : "Access Key ID"}
        defaultValue={profile?.accessKeyId ?? ""}
        placeholder="AKIAIOSFODNN7EXAMPLE"
        info={provider !== "aws" ? "Required for this provider" : undefined}
      />
      <Form.PasswordField
        id="secretAccessKey"
        title={provider !== "aws" ? "Secret Access Key *" : "Secret Access Key"}
        defaultValue={profile?.secretAccessKey ?? ""}
        placeholder="wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY"
        info={provider !== "aws" ? "Required for this provider" : undefined}
      />
      <Form.PasswordField
        id="sessionToken"
        title="Session Token"
        defaultValue={profile?.sessionToken ?? ""}
        placeholder="Optional for temporary credentials"
      />

      <Form.Separator />
      <Form.Description title="Defaults" text="Default values for bucket, prefix, and CDN." />

      <Form.TextField
        id="defaultBucket"
        title="Default Bucket"
        defaultValue={profile?.defaultBucket ?? ""}
        placeholder="my-bucket"
      />
      <Form.TextField
        id="defaultPrefix"
        title="Default Prefix"
        defaultValue={profile?.defaultPrefix ?? ""}
        placeholder="uploads/"
      />
      <Form.TextField
        id="cdnDomain"
        title="CDN Domain"
        defaultValue={profile?.cdnDomain ?? ""}
        placeholder="https://cdn.example.com"
        info="Public CDN URL for viewing images"
      />

      <Form.Separator />
      <Form.Description title="Upload Settings" text="Configure upload behavior and file naming." />

      <Form.Dropdown id="conflictPolicy" title="Conflict Policy" defaultValue={profile?.conflictPolicy ?? "prompt"}>
        <Form.Dropdown.Item value="prompt" title="Prompt" />
        <Form.Dropdown.Item value="overwrite" title="Overwrite" />
        <Form.Dropdown.Item value="skip" title="Skip" />
        <Form.Dropdown.Item value="rename" title="Rename" />
      </Form.Dropdown>

      <Form.TextField
        id="namingPattern"
        title="Naming Pattern"
        defaultValue={profile?.namingPattern ?? "{name}_{datetime}.{ext}"}
        placeholder="{name}_{datetime}.{ext}"
        info={patternHelpText}
      />

      <Form.TextField
        id="presignedUrlExpirySeconds"
        title="Presigned URL Expiry (seconds)"
        defaultValue={String(profile?.presignedUrlExpirySeconds ?? 900)}
        placeholder="900"
      />
    </Form>
  );
}
