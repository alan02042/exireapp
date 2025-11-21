// src/features/business-applications/SocialLinksField.tsx
/* eslint-disable tailwindcss/classnames-order */
'use client';

import * as React from 'react';
import { useMemo } from 'react';
import {
  useFieldArray,
  Controller,
  useFormContext,
  type Control,
  type FieldValues,
} from 'react-hook-form';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import {
  Select,
  SelectTrigger,
  SelectContent,
  SelectItem,
  SelectValue,
} from '@/components/ui/select';
import { Trash2, Plus, Link as LinkIcon } from 'lucide-react';

export type SocialType =
  | 'google'
  | 'facebook'
  | 'instagram'
  | 'linkedin'
  | 'tiktok'
  | 'youtube'
  | 'x';

export type SocialLinkRow = { type: SocialType; url: string };

type Option = { value: SocialType; label: string; placeholder?: string };

const DEFAULT_OPTIONS: Option[] = [
  {
    value: 'google',
    label: 'Google Business Profile',
    placeholder: 'https://maps.google.com/...',
  },
  {
    value: 'facebook',
    label: 'Facebook',
    placeholder: 'https://facebook.com/yourbrand',
  },
  {
    value: 'instagram',
    label: 'Instagram',
    placeholder: 'https://instagram.com/yourbrand',
  },
  {
    value: 'linkedin',
    label: 'LinkedIn',
    placeholder: 'https://linkedin.com/company/yourbrand',
  },
  {
    value: 'tiktok',
    label: 'TikTok',
    placeholder: 'https://tiktok.com/@yourbrand',
  },
  {
    value: 'youtube',
    label: 'YouTube',
    placeholder: 'https://youtube.com/@yourbrand',
  },
  {
    value: 'x',
    label: 'X (Twitter)',
    placeholder: 'https://x.com/yourbrand',
  },
];

function httpsify(v?: string) {
  if (!v) return '';
  const s = v.trim();
  if (!s) return '';
  if (s.startsWith('http://') || s.startsWith('https://')) return s;
  return `https://${s}`;
}

function isUrlish(v?: string) {
  if (!v) return true;
  const s = v.trim();
  if (!s) return true;
  try {
    const u = new URL(s.startsWith('http') ? s : `https://${s}`);
    return !!u.host && !!u.protocol;
  } catch {
    return false;
  }
}

export type SocialLinksFieldProps<T extends FieldValues = any> = {
  /** RHF control; defaults to useFormContext().control if omitted */
  control?: Control<T>;
  /** Field path for the array (e.g., "socials") */
  name?: string;
  /** Optional label above the list */
  label?: string;
  /** Optional helper under the label */
  description?: string;
  /** Maximum rows allowed */
  maxRows?: number;
  /** Options to show; defaults to common networks */
  options?: Option[];
  /** Disallow duplicate social types across rows */
  preventDuplicates?: boolean;
  /** ClassName for outer container */
  className?: string;
};

export function SocialLinksField<T extends FieldValues>({
  control: controlProp,
  name = 'socials',
  label = 'Social profiles',
  description = 'Add links to your business profiles. Include at least one.',
  maxRows = 7,
  options = DEFAULT_OPTIONS,
  preventDuplicates = true,
  className,
}: SocialLinksFieldProps<T>) {
  const { control: ctxControl, formState, setError, clearErrors, getValues } =
    useFormContext<T>();
  const control = controlProp ?? ctxControl;

  const { fields, append, remove, update } = useFieldArray({
    control,
    name: name as any,
  });

  // Compute which types are already used to optionally disable dupes
  const usedTypes = useMemo(() => {
    const vals: SocialLinkRow[] = (getValues(name as any) as any) || [];
    return new Set(vals?.map((v) => v?.type).filter(Boolean));
  }, [getValues, name]);

  const canAdd = fields.length < maxRows;

  const addRow = () => {
    if (!canAdd) return;
    // Choose the first available type that isn't used yet
    const available = options
      .map((o) => o.value)
      .find((t) => !preventDuplicates || !usedTypes.has(t)) as
      | SocialType
      | undefined;

    append({
      type: (available ?? options[0].value) as any,
      url: '',
    } as any);
  };

  const onUrlBlur = (idx: number, v: string) => {
    const fixed = httpsify(v);
    if (fixed !== v) {
      const row = fields[idx] as any;
      update(idx, { ...row, url: fixed });
    }
  };

  const onTypeChange = (idx: number, newType: SocialType) => {
    if (preventDuplicates && usedTypes.has(newType)) {
      setError(`${name}.${idx}.type` as any, {
        type: 'manual',
        message: 'Already added this network.',
      });
      return;
    }
    clearErrors(`${name}.${idx}.type` as any);
    const row = fields[idx] as any;
    update(idx, { ...row, type: newType });
  };

  return (
    <div className={cn('space-y-2', className)}>
      <div>
        <Label className="font-medium">{label}</Label>
        {description && (
          <p className="mt-1 text-sm text-muted-foreground">{description}</p>
        )}
      </div>

      <div className="space-y-3">
        {fields.length === 0 && (
          <div className="text-sm text-muted-foreground">
            No socials added yet.
          </div>
        )}

        {fields.map((field, idx) => {
          const rowError =
            (formState?.errors as any)?.[name]?.[idx] as
              | { type?: { message?: string }; url?: { message?: string } }
              | undefined;

          const selected = (getValues(`${name}.${idx}.type` as any) ||
            (field as any).type) as SocialType;

          const placeholder =
            options.find((o) => o.value === selected)?.placeholder ||
            'https://…';

          return (
            <div
              key={field.id}
              className="grid grid-cols-1 items-start gap-2 md:grid-cols-[220px_1fr_96px]"
            >
              {/* Type */}
              <Controller
                control={control}
                name={`${name}.${idx}.type` as any}
                render={({ field: f }) => (
                  <div className="space-y-1">
                    <Label className="sr-only">Type</Label>
                    <Select
                      value={f.value as SocialType}
                      onValueChange={(v) => onTypeChange(idx, v as SocialType)}
                    >
                      <SelectTrigger className="h-9 rounded-[10px]">
                        <SelectValue placeholder="Select a network" />
                      </SelectTrigger>
                      <SelectContent>
                        {options.map((o) => (
                          <SelectItem
                            key={o.value}
                            value={o.value}
                            disabled={
                              preventDuplicates &&
                              usedTypes.has(o.value) &&
                              o.value !== selected
                            }
                          >
                            {o.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {rowError?.type?.message && (
                      <p className="text-xs text-destructive">
                        {rowError.type.message}
                      </p>
                    )}
                  </div>
                )}
              />

              {/* URL */}
              <Controller
                control={control}
                name={`${name}.${idx}.url` as any}
                render={({ field: f }) => (
                  <div className="space-y-1">
                    <Label className="sr-only">URL</Label>
                    <div className="relative">
                      <Input
                        className="rounded-[10px] pr-9"
                        placeholder={placeholder}
                        value={f.value || ''}
                        onChange={(
                          e: React.ChangeEvent<HTMLInputElement>,
                        ) => {
                          const v = e.target.value;
                          f.onChange(v);
                          // Clear error as user types
                          if (isUrlish(v)) {
                            clearErrors(`${name}.${idx}.url` as any);
                          }
                        }}
                        onBlur={(e: React.ChangeEvent<HTMLInputElement>) => {
                          const v = e.target.value;
                          if (!isUrlish(v)) {
                            setError(`${name}.${idx}.url` as any, {
                              type: 'validate',
                              message: 'Enter a valid URL',
                            });
                          }
                          onUrlBlur(idx, v);
                          f.onBlur();
                        }}
                      />
                      <LinkIcon className="absolute right-2 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                    </div>
                    {rowError?.url?.message && (
                      <p className="text-xs text-destructive">
                        {rowError.url.message}
                      </p>
                    )}
                  </div>
                )}
              />

              {/* Remove */}
              <div className="flex md:justify-end">
                <Button
                  type="button"
                  variant="outline"
                  className="rounded-[10px] w-full md:w-auto"
                  onClick={() => remove(idx)}
                >
                  <Trash2 className="mr-2 size-4" />
                  Remove
                </Button>
              </div>
            </div>
          );
        })}
      </div>

      <div className="pt-1">
        <Button
          type="button"
          variant="secondary"
          className="rounded-[10px]"
          onClick={addRow}
          disabled={!canAdd}
        >
          <Plus className="mr-2 size-4" />
          Add social
        </Button>
        {!canAdd && (
          <p className="mt-2 text-xs text-muted-foreground">
            You’ve reached the maximum of {maxRows} links.
          </p>
        )}
      </div>
    </div>
  );
}

export default SocialLinksField;
