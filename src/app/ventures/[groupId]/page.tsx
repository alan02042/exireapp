//src/app/ventures/[groupId]/page.tsx
import { notFound } from "next/navigation";
import AppLayout from "@/components/layout/AppLayout";
import { adminDb } from "@/lib/firebase-admin";
import type { Group } from "@/types/group";
import Image from "next/image"

export const dynamic = "force-dynamic";

type Props = { params: { groupId: string } };

function serialize(g: any) {
  const j = JSON.parse(JSON.stringify(g, (_k, v) => {
    if (v?.toMillis) return v.toMillis();
    if (v instanceof Date) return v.getTime();
    return v;
  }));
  return j;
}

export default async function VentureDetailPage({ params }: Props) {
  const snap = await adminDb.collection("groups").doc(params.groupId).get();
  if (!snap.exists) return notFound();

  const venture = { id: snap.id, ...(snap.data() as Omit<Group,"id">) } as Group;
  if (venture.groupType !== "venture") return notFound();

  const v = serialize(venture);

  return (
    <AppLayout>
      <main className="mx-auto max-w-3xl p-4">
        <h1 className="text-2xl font-semibold">{v.name}</h1>
        <p className="text-muted-foreground mt-1">
          {v.city}{v.city && v.state ? ", " : ""}{v.state}
          {v.eventDate ? ` · ${new Date(v.eventDate).toLocaleString()}` : ""}
        </p>

        {v.imageUrl ? (
          <Image
            src={v.imageUrl}
            alt={v.name}
            className="mt-4 w-full rounded-2xl object-cover"
          />
        ) : null}

        <section className="prose mt-6">
          <p>{v.description}</p>
        </section>
      </main>
    </AppLayout>
  );
}
