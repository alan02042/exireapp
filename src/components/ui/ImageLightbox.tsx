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
  // Handle clicks on the backdrop to close the modal
  const handleBackdropClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.target === e.currentTarget) {
      onClose();
    }
  };

  return (
    <div 
      className="fixed inset-0 bg-black bg-opacity-80 flex items-center justify-center z-50 p-4"
      onClick={handleBackdropClick}
    >
      <div className="relative max-w-4xl max-h-[90vh]">
        <Image
          src={imageUrl}
          alt="Expanded view"
          width={1600}
          height={900}
          className="object-contain w-full h-full"
          style={{ maxWidth: '90vw', maxHeight: '90vh' }}
        />
      </div>
      <Button
        variant="ghost"
        size="xs"
        onClick={onClose}
        className="absolute top-4 right-4 text-white hover:text-white hover:bg-white/10 rounded-full h-10 w-10"
      >
        <X className="h-6 w-6" />
        <span className="sr-only">Close</span>
      </Button>
    </div>
  );
}
