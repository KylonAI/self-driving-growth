"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useCreateLaunch } from "@/lib/launches/client";
import {
  accountOptions,
  directionOptions,
  platformOptions,
  scaleOptions,
  statusOptions,
} from "@/lib/launches/metadata";
import type { SelectOption } from "@/lib/app-definition/types";

interface Draft {
  title: string;
  launch_date: string;
  platform: string;
  scale: string;
  launch_type: string;
  account: string;
  status: string;
  content: string;
  hook: string;
  cta: string;
}

function emptyDraft(date: string | null, account: string | null, platform: string | null): Draft {
  return {
    title: "",
    launch_date: date ?? "",
    platform: platform ?? "x",
    scale: "",
    launch_type: "",
    account: account ?? "",
    status: date ? "planned" : "idea",
    content: "",
    hook: "",
    cta: "",
  };
}

function OptionSelect({
  id,
  label,
  value,
  options,
  placeholder,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  options: SelectOption[];
  placeholder: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="grid min-w-0 gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Select value={value || undefined} onValueChange={onChange}>
        <SelectTrigger id={id} className="w-full">
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.id} value={option.id}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

export function NewLaunchDialog({
  open,
  defaultDate,
  defaultAccount,
  defaultPlatform,
  onOpenChange,
}: {
  open: boolean;
  defaultDate: string | null;
  defaultAccount: string | null;
  defaultPlatform: string | null;
  onOpenChange: (open: boolean) => void;
}) {
  const createLaunch = useCreateLaunch();
  const [draft, setDraft] = useState(() => emptyDraft(defaultDate, defaultAccount, defaultPlatform));

  useEffect(() => {
    if (open) {
      setDraft(emptyDraft(defaultDate, defaultAccount, defaultPlatform));
      createLaunch.reset();
    }
    // Reset only when the dialog opens for a new day.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, defaultDate]);

  const set = (key: keyof Draft) => (value: string) =>
    setDraft((current) => ({ ...current, [key]: value }));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!draft.title.trim()) return;
    const data = Object.fromEntries(
      Object.entries(draft).filter(([, value]) => value.trim() !== ""),
    ) as Partial<Draft> & { title: string };
    await createLaunch.mutateAsync(data);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>New post</DialogTitle>
            <DialogDescription>
              Put it on the calendar now; owner, assets and results can be filled in later.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-1.5">
            <Label htmlFor="launch-title">Post</Label>
            <Input
              id="launch-title"
              autoFocus
              required
              placeholder="Company harness technical blog"
              value={draft.title}
              onChange={(event) => set("title")(event.target.value)}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid min-w-0 gap-1.5">
              <Label htmlFor="launch-date">Post date</Label>
              <Input
                id="launch-date"
                type="date"
                value={draft.launch_date}
                onChange={(event) => set("launch_date")(event.target.value)}
              />
            </div>
            <OptionSelect
              id="launch-platform"
              label="Platform"
              value={draft.platform}
              options={platformOptions}
              placeholder="Choose platform"
              onChange={set("platform")}
            />
            <OptionSelect
              id="launch-account"
              label="Posting account"
              value={draft.account}
              options={accountOptions}
              placeholder="Choose account"
              onChange={set("account")}
            />
            <OptionSelect
              id="launch-direction"
              label="Content direction"
              value={draft.launch_type}
              options={directionOptions}
              placeholder="Choose direction"
              onChange={set("launch_type")}
            />
            <OptionSelect
              id="launch-scale"
              label="Launch size"
              value={draft.scale}
              options={scaleOptions}
              placeholder="Not a launch"
              onChange={set("scale")}
            />
            <OptionSelect
              id="launch-status"
              label="Status"
              value={draft.status}
              options={statusOptions}
              placeholder="Choose status"
              onChange={set("status")}
            />
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="launch-content">Content</Label>
            <Textarea
              id="launch-content"
              rows={4}
              placeholder="What the post says, or a draft of the copy"
              value={draft.content}
              onChange={(event) => set("content")(event.target.value)}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="launch-hook">Hook / angle</Label>
              <Input
                id="launch-hook"
                value={draft.hook}
                onChange={(event) => set("hook")(event.target.value)}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="launch-cta">CTA / conversion goal</Label>
              <Input
                id="launch-cta"
                value={draft.cta}
                onChange={(event) => set("cta")(event.target.value)}
              />
            </div>
          </div>

          {createLaunch.isError ? (
            <p role="alert" className="text-body-sm text-destructive">
              {createLaunch.error.message}
            </p>
          ) : null}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!draft.title.trim() || createLaunch.isPending}>
              {createLaunch.isPending ? "Saving" : "Add to calendar"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
