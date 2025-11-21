// src/components/ui/ImageLightbox.tsx
'use client'

import React from 'react';
import Image from 'next/image';
import { X } from 'lucide-react';
import { Button } from './button';

interface ImageLightboxProps {
  imageUrl: string;
  onClose: () => void;
}

export function ImageLightbox({ imageUrl, onClose }: ImageLightboxProps) {
  // Close when clicking backdrop or pressing Enter/Space
  const handleBackdropClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.target === e.currentTarget) {
      onClose();
    }
  };

  const handleBackdropKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
      onClick={handleBackdropClick}
      onKeyDown={handleBackdropKey}
      role="button"
      tabIndex={0}               // allows keyboard interaction
      aria-label="Close image lightbox"
    >
      <div className="relative max-w-4xl max-h-[90vh]">
        <Image
          src={imageUrl}
          alt="Expanded view"
          width={1600}
          height={900}
          className="object-contain size-full"
          style={{ maxWidth: '90vw', maxHeight: '90vh' }}
        />
      </div>

      <Button
        variant="ghost"
        size="xs"
        onClick={onClose}
        className="absolute right-4 top-4 size-10 rounded-full text-white hover:bg-white/10 hover:text-white"
      >
        <X className="size-6" />
        <span className="sr-only">Close</span>
      </Button>
    </div>
  );
}
