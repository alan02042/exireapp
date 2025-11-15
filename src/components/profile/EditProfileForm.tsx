// src/components/profile/EditProfileForm.tsx
"use client";

import { useState, useRef, useEffect } from "react";
import { useAuth } from "@/lib/auth";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { UserAvatar } from "@/components/ui/UserAvatar";
import { useOptimisticUpdate } from "@/hooks/use-optimistic-update";
import { uploadImage } from "@/services/storage-service";
import imageCompression from "browser-image-compression";
import { auth } from "@/lib/firebase";

// NEW: handle utils
import { normalizeHandleInput } from "@/lib/handle";
import { checkHandleAvailability, changeUserHandle } from "@/lib/user-actions";

type HandleStatus = "idle" | "checking" | "ok" | "taken" | "invalid" | "unchanged";

export function EditProfileForm() {
  const { currentUser, updateCurrentUser } = useAuth();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const initialHandle = (currentUser?.handle ?? "").toLowerCase();
  const [handle, setHandle] = useState<string>(initialHandle);
  const [handleStatus, setHandleStatus] = useState<HandleStatus>("idle");
  const [handleMsg, setHandleMsg] = useState<string>("");

  const [form, setForm] = useState({
    name: currentUser?.name || "",
    bio: currentUser?.bio || "",
    location: currentUser?.location || "",
    avatarUrl: currentUser?.avatarUrl || "",
    photoURL: currentUser?.photoURL || "",
  });

  const { optimisticUpdate } = useOptimisticUpdate();

  // ─────────────────────────────────────────────────────────────
  // Handle: debounced availability check (read-only)
  // ─────────────────────────────────────────────────────────────
  useEffect(() => {
    const desired = normalizeHandleInput(handle);
    if (!desired) {
      setHandleStatus("invalid");
      setHandleMsg("Handle is required.");
      return;
    }

    if (desired === initialHandle) {
      setHandleStatus("unchanged");
      setHandleMsg("This is your current handle.");
      return;
    }

    setHandleStatus("checking");
    setHandleMsg("Checking availability…");

    const t = setTimeout(async () => {
      try {
        const r = await checkHandleAvailability(desired);
        if (!r.valid) {
          setHandleStatus("invalid");
          setHandleMsg("Only letters, numbers, dot, underscore, hyphen. 3–30 chars.");
        } else if (r.available) {
          setHandleStatus("ok");
          setHandleMsg("Available ✓");
        } else {
          setHandleStatus("taken");
          setHandleMsg(r.suggestion ? `Taken. Try @${r.suggestion}` : "Taken.");
        }
      } catch (e: any) {
        setHandleStatus("invalid");
        setHandleMsg(e?.message || "Unable to check handle.");
      }
    }, 400);

    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handle, initialHandle]);

  const handleChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>
  ) => {
    const { name, value } = e.target;
    setForm((prev) => ({ ...prev, [name]: value }));
  };

  // ─────────────────────────────────────────────────────────────
  // Avatar upload (optimistic preview → compress → upload → commit)
  // ─────────────────────────────────────────────────────────────
  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const userId = currentUser?.id ?? currentUser?.uid; // ID-first
    if (!file || !userId) return;
  
    const prevAvatar = form.avatarUrl;
  
    await optimisticUpdate(
      () => {
        const previewUrl = URL.createObjectURL(file);
        setForm((prev) => ({ ...prev, avatarUrl: previewUrl }));
        updateCurrentUser({ avatarUrl: previewUrl });
      },
      async () => {
        const compressedFile = await imageCompression(file, {
          maxSizeMB: 0.8,
          maxWidthOrHeight: 512,
          useWebWorker: true,
        });
  
        const arrayBuffer = await compressedFile.arrayBuffer();
  
        const uploadedUrl = await uploadImage({
          fileData: arrayBuffer,
          fileName: compressedFile.name,
          contentType: compressedFile.type,
          destinationPath: `avatars/${userId}/original`,
        });
  
        if (!uploadedUrl) throw new Error('Upload returned empty URL');
  
        setForm((prev) => ({ ...prev, avatarUrl: uploadedUrl }));
        updateCurrentUser({ avatarUrl: uploadedUrl });
  
        return uploadedUrl;
      },
      () => {
        setForm((prev) => ({ ...prev, avatarUrl: prevAvatar }));
        updateCurrentUser({ avatarUrl: prevAvatar });
      },
      {
        successMessage: 'Avatar uploaded successfully!',
        errorMessage: 'Failed to upload avatar.',
      }
    );
  };

  // ─────────────────────────────────────────────────────────────
  // Save changes: change handle first (if needed), then other fields via API
  // ─────────────────────────────────────────────────────────────
  const handleSubmit = async () => {
    const userId = currentUser?.id ?? currentUser?.uid; // ID-first
    if (!userId) return;

    // 1) Handle change (only if user changed it)
    const desired = normalizeHandleInput(handle);
    const currently = (currentUser?.handle ?? "").toLowerCase();

    if (desired && desired !== currently) {
      if (handleStatus === "checking") {
        setHandleMsg("Still checking availability…");
        return;
      }
      if (handleStatus === "invalid" || handleStatus === "taken") {
        // block save if invalid/taken
        return;
      }
      try {
        const idToken = await auth.currentUser?.getIdToken(true);
        const newHandle = await changeUserHandle(desired, idToken);
        updateCurrentUser({ handle: newHandle });
        setHandle(newHandle);
        setHandleStatus("unchanged");
        setHandleMsg("Handle updated ✓");
      } catch (e: any) {
        setHandleStatus("invalid");
        setHandleMsg(e?.message || "Failed to change handle.");
        return; // don’t proceed to other updates if handle change failed
      }
    }

    // 2) Other profile fields (optimistic) — call API route, not server module
    const previous = {
      name: currentUser?.name || "",
      bio: currentUser?.bio || "",
      location: currentUser?.location || "",
      avatarUrl: currentUser?.avatarUrl || "",
      photoURL: currentUser?.photoURL || "",
    };

    await optimisticUpdate(
      () => {
        updateCurrentUser({
          name: form.name,
          bio: form.bio,
          location: form.location,
          avatarUrl: form.avatarUrl,
          photoURL: form.photoURL,
        });
      },
      async () => {
        const idToken = await auth.currentUser?.getIdToken(true);
        if (!idToken) throw new Error("Not authenticated");

        const fd = new FormData();
        fd.append("userId", userId);
        // include only fields that should be updated (empty string -> null server side)
        fd.append("name", form.name ?? "");
        fd.append("bio", form.bio ?? "");
        fd.append("location", form.location ?? "");
        // avatarUrl is already set via upload, send it so photoURL stays in sync
        if (form.avatarUrl) fd.append("avatarUrl", form.avatarUrl);

        const res = await fetch("/api/users/update-profile", {
          method: "POST",
          headers: { Authorization: `Bearer ${idToken}` },
          body: fd,
        });

        const data = await res.json().catch(() => ({}));
        if (!res.ok || data?.success === false) {
          throw new Error(data?.message || "Update failed");
        }
        return true;
      },
      () => {
        updateCurrentUser(previous);
        setForm(previous);
      },
      {
        successMessage: "Profile updated!",
        errorMessage: "Failed to update profile.",
      }
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center space-x-4">
        <UserAvatar
          user={{ name: form.name, avatarUrl: form.avatarUrl || null, photoURL: form.photoURL || null }}
          size="xl"
        />
        <div>
          <Button variant="outline" onClick={() => fileInputRef.current?.click()}>
            Change Avatar
          </Button>
          <input
            type="file"
            accept="image/*"
            onChange={handleAvatarChange}
            ref={fileInputRef}
            hidden
          />
        </div>
      </div>

      <div className="space-y-4">
        {/* Handle field */}
        <p className="font-semibold">Handle</p>
        <div className="flex items-center gap-2">
          <span className="px-2 py-2 border rounded bg-muted select-none">@</span>
          <Input
            value={handle}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
              setHandle(normalizeHandleInput(e.target.value))
            }
            placeholder="your.handle"
          />
        </div>
        <p
          className={
            handleStatus === "ok" || handleStatus === "unchanged"
              ? "text-sm text-green-600"
              : handleStatus === "taken" || handleStatus === "invalid"
              ? "text-sm text-red-600"
              : "text-sm text-muted-foreground"
          }
        >
          {handleMsg}
        </p>

        <p className="font-semibold">Edit Your Name</p>
        <Input name="name" value={form.name} onChange={handleChange} />

        <p className="font-semibold">Edit Your Bio</p>
        <Textarea
          name="bio"
          value={form.bio}
          onChange={handleChange}
          placeholder="Tell people a bit about yourself..."
        />

        <p className="font-semibold">Change Location</p>
        <Input name="location" value={form.location} onChange={handleChange} />
      </div>

      <Button
        onClick={handleSubmit}
        disabled={
          handleStatus === "checking" ||
          handleStatus === "invalid" ||
          handleStatus === "taken"
        }
      >
        Save Changes
      </Button>
    </div>
  );
}
