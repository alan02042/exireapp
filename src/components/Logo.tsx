"use client";

import Image from "next/image";
import Link from "next/link";
import { cn } from '@/lib/utils';

interface LogoProps {
  href?: string;
  className?: string;
}

export function Logo({ href = "/", className }: LogoProps) {
  return (
    <Link href={href} className={cn("flex items-center space-x-2", className)}>
      <Image 
        src="/Exire-logo.webp" 
        width={30} 
        height={30} 
        alt="Exire Logo"
        priority
      />
    </Link>
  );
}
