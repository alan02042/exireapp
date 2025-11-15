"use client";

// src/components/LoadingCard.tsx
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Loader2 } from 'lucide-react';

export function LoadingCard() {
    return (
        <Card>
            <CardHeader>
                <CardTitle className="flex items-center">
                    <Loader2 className="mr-2 h-5 w-5 text-muted-foreground animate-spin" />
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