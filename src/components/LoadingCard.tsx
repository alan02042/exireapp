// src/components/LoadingCard.tsx
/* eslint-disable tailwindcss/classnames-order */
"use client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Loader2 } from 'lucide-react';

export function LoadingCard() {
    return (
        <Card>
            <CardHeader>
                <CardTitle className="flex items-center">
                    <Loader2 className="mr-2 size-5 text-muted-foreground animate-spin" />
                    Loading...
                </CardTitle>
            </CardHeader>
            <CardContent>
                <p className="text-muted-foreground">
                    Loading Feature Flags...
                </p>
            </CardContent>
        </Card>
    )
}