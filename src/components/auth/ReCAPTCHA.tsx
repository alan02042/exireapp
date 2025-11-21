// src/components/auth/ReCAPTCHA.tsx
'use client';

import React, { forwardRef, useImperativeHandle, useRef } from 'react';
import ReCAPTCHA, { type ReCAPTCHA as ReCAPTCHARef } from 'react-google-recaptcha';

export type ReCAPTCHAV2Handle = { reset: () => void };

interface ReCAPTCHAProps {
  onChange: (value: string | null) => void;
  onExpire?: () => void;
}

const ReCAPTCHAComponent = forwardRef<ReCAPTCHAV2Handle, ReCAPTCHAProps>(
  ({ onChange, onExpire }, ref) => {
    const siteKey = process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY;

    console.log(
      'RECAPTCHA siteKey in ReCAPTCHA.tsx:',
      process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY
    );

    const inner = useRef<ReCAPTCHARef>(null);

    useImperativeHandle(ref, () => ({
      reset: () => inner.current?.reset?.(),
    }));

    if (!siteKey) {
      console.warn('Missing NEXT_PUBLIC_RECAPTCHA_SITE_KEY');
      return null;
    }

    return (
      <ReCAPTCHA
        key={siteKey}
        ref={inner}
        sitekey={siteKey}
        onChange={onChange}
        onExpired={onExpire}
      />
    );
  }
);

// ✅ Fix: add display name
ReCAPTCHAComponent.displayName = "ReCAPTCHAComponent";

export default ReCAPTCHAComponent;
