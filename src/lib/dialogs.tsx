// src/lib/dialogs.tsx
'use client';

import * as React from 'react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { CheckCircle2, CircleAlert, Info, XCircle } from 'lucide-react';

/* ─────────────────────────────────────────────────────────────
 * Tiny state hook
 * ──────────────────────────────────────────────────────────── */
export function useDialogState(initial = false) {
  const [open, setOpen] = React.useState<boolean>(initial);
  const openDialog = React.useCallback(() => setOpen(true), []);
  const closeDialog = React.useCallback(() => setOpen(false), []);
  return { open, setOpen, openDialog, closeDialog };
}

/* ─────────────────────────────────────────────────────────────
 * Base dialog shell (title/description/icon + flexible body/footer)
 * ──────────────────────────────────────────────────────────── */
type BaseDialogSize = 'sm' | 'md' | 'lg' | 'xl';

export type BaseDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title?: React.ReactNode;
  description?: React.ReactNode;
  icon?: React.ReactNode;
  size?: BaseDialogSize;
  className?: string;
  children?: React.ReactNode;  // body
  footer?: React.ReactNode;    // actions
  /** When true, content gets a subtle max-h + scroll */
  scrollBody?: boolean;
};

const sizeClass: Record<BaseDialogSize, string> = {
  sm: 'sm:max-w-[420px]',
  md: 'sm:max-w-[520px]',
  lg: 'sm:max-w-[640px]',
  xl: 'sm:max-w-[760px]',
};

export function BaseDialog({
  open,
  onOpenChange,
  title,
  description,
  icon,
  size = 'md',
  className,
  children,
  footer,
  scrollBody = false,
}: BaseDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={cn('rounded-2xl', sizeClass[size], className)}>
        {(title || description || icon) && (
          <DialogHeader className="space-y-1">
            <div className="flex items-start gap-2">
              {icon ? <div className="mt-0.5">{icon}</div> : null}
              <div>
                {title ? <DialogTitle className="font-headline">{title}</DialogTitle> : null}
                {description ? (
                  <DialogDescription className="mt-1">{description}</DialogDescription>
                ) : null}
              </div>
            </div>
          </DialogHeader>
        )}

        <div className={cn(scrollBody && 'max-h-[55vh] overflow-auto pr-1')}>
          {children}
        </div>

        {footer ? <DialogFooter className="gap-2">{footer}</DialogFooter> : null}
      </DialogContent>
    </Dialog>
  );
}

/* ─────────────────────────────────────────────────────────────
 * Confirm dialog (OK/Cancel)
 * ──────────────────────────────────────────────────────────── */
export type ConfirmDialogProps = Omit<BaseDialogProps, 'footer' | 'children'> & {
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm?: () => void | Promise<void>;
  onCancel?: () => void;
  loading?: boolean;
  destructive?: boolean;
  /** Optional custom body content between header and footer */
  body?: React.ReactNode;
  /** Disable the confirm button */
  confirmDisabled?: boolean;
  /** Disable the cancel button */
  cancelDisabled?: boolean;
};

export function ConfirmDialog({
  open,
  onOpenChange,
  title = 'Are you sure?',
  description,
  icon,
  size = 'sm',
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  onConfirm,
  onCancel,
  loading = false,
  destructive = false,
  body,
  confirmDisabled,
  cancelDisabled,
}: ConfirmDialogProps) {
  const [localLoading, setLocalLoading] = React.useState(false);
  const busy = loading || localLoading;

  async function handleConfirm() {
    if (!onConfirm) return onOpenChange(false);
    try {
      setLocalLoading(true);
      await onConfirm();
      onOpenChange(false);
    } finally {
      setLocalLoading(false);
    }
  }

  function handleCancel() {
    onCancel?.();
    onOpenChange(false);
  }

  return (
    <BaseDialog
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      description={description}
      icon={icon ?? (destructive ? <XCircle className="h-5 w-5 text-destructive" /> : <Info className="h-5 w-5 text-primary" />)}
      size={size}
      footer={
        <>
          <Button variant="outline" onClick={handleCancel} disabled={busy || !!cancelDisabled} className="rounded-[12px]">
            {cancelLabel}
          </Button>
          <Button
            onClick={handleConfirm}
            disabled={busy || !!confirmDisabled}
            variant={destructive ? 'destructive' : 'default'}
            className="rounded-[12px]"
          >
            {busy ? 'Working…' : confirmLabel}
          </Button>
        </>
      }
    >
      {body}
    </BaseDialog>
  );
}

/* ─────────────────────────────────────────────────────────────
 * Result dialog (success / error / info)
 * ──────────────────────────────────────────────────────────── */
type ResultKind = 'success' | 'error' | 'info';

const resultIcon: Record<ResultKind, React.ReactNode> = {
  success: <CheckCircle2 className="h-5 w-5 text-green-600" />,
  error: <XCircle className="h-5 w-5 text-destructive" />,
  info: <CircleAlert className="h-5 w-5 text-primary" />,
};

export type ResultDialogProps = Omit<BaseDialogProps, 'footer' | 'icon'> & {
  kind?: ResultKind;
  primaryLabel?: string;
  secondaryLabel?: string;
  onPrimary?: () => void | Promise<void>;
  onSecondary?: () => void;
  primaryVariant?: 'default' | 'outline' | 'destructive' | 'secondary' | 'ghost';
  secondaryVariant?: 'default' | 'outline' | 'destructive' | 'secondary' | 'ghost';
  loading?: boolean;
};

export function ResultDialog({
  open,
  onOpenChange,
  title,
  description,
  kind = 'info',
  size = 'sm',
  children,
  primaryLabel = 'OK',
  secondaryLabel,
  onPrimary,
  onSecondary,
  primaryVariant = 'default',
  secondaryVariant = 'outline',
  loading = false,
  scrollBody,
  className,
}: ResultDialogProps) {
  const [localLoading, setLocalLoading] = React.useState(false);
  const busy = loading || localLoading;

  async function handlePrimary() {
    if (!onPrimary) return onOpenChange(false);
    try {
      setLocalLoading(true);
      await onPrimary();
      onOpenChange(false);
    } finally {
      setLocalLoading(false);
    }
  }

  function handleSecondary() {
    onSecondary?.();
    onOpenChange(false);
  }

  return (
    <BaseDialog
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      description={description}
      icon={resultIcon[kind]}
      size={size}
      className={className}
      scrollBody={scrollBody}
      footer={
        <>
          {secondaryLabel ? (
            <Button
              variant={secondaryVariant}
              onClick={handleSecondary}
              disabled={busy}
              className="rounded-[12px]"
            >
              {secondaryLabel}
            </Button>
          ) : null}
          <Button
            variant={primaryVariant}
            onClick={handlePrimary}
            disabled={busy}
            className="rounded-[12px]"
          >
            {busy ? 'Working…' : primaryLabel}
          </Button>
        </>
      }
    >
      {children}
    </BaseDialog>
  );
}
