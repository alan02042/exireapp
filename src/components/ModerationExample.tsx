// src/components/ModerationExample.tsx
"use client"
import { useState, useTransition } from "react";
import { moderateText } from "@/services/content-service";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Loader2, ShieldQuestion, CheckCircle2, XCircle } from "lucide-react";
import { useToast } from "@/hooks/use-toast";

type ModerationResult = "safe" | "unsafe" | null;

export function ModerationExample() {
  const [text, setText] = useState("");
  const [result, setResult] = useState<ModerationResult>(null);
  const [isPending, startTransition] = useTransition();
  const { toast } = useToast();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) {
      toast({
        variant: "destructive",
        title: "Input required",
        description: "Please enter some text to moderate.",
      });
      return;
    }
    
    startTransition(async () => {
        try {
            const isAppropriate = await moderateText(text);
            setResult(isAppropriate ? "safe" : "unsafe");
        } catch (error: any) {
            console.error("Moderation check failed:", error);
            toast({
                variant: "destructive",
                title: "An Error Occurred",
                description: error.message || "Failed to moderate text. Please try again.",
            });
            setResult(null);
        }
    });
  };

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Test the AI's ability to detect inappropriate content.
      </p>
      <form onSubmit={handleSubmit} className="space-y-3">
        <Textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Enter text to check..."
          className="resize-none"
          disabled={isPending}
        />
        <Button type="submit" disabled={isPending || !text.trim()} className="w-full">
          {isPending ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Checking...
            </>
          ) : (
            <>
              <ShieldQuestion className="mr-2 h-4 w-4" />
              Check Content
            </>
          )}
        </Button>
      </form>
      {result && (
         <div className="flex items-center justify-center p-3 rounded-md bg-muted">
            {result === "safe" ? (
                <Badge variant="default" className="bg-green-600 hover:bg-green-700">
                    <CheckCircle2 className="mr-2 h-4 w-4" />
                    Content is Appropriate
                </Badge>
            ) : (
                <Badge variant="destructive">
                    <XCircle className="mr-2 h-4 w-4" />
                    Content is Inappropriate
                </Badge>
            )}
        </div>
      )}
    </div>
  );
}
