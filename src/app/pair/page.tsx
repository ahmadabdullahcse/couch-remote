import type { Metadata } from "next";
import { Pairing } from "@/components/pairing";

export const metadata: Metadata = { title: "Pair your phone · Couch Remote" };

export default function PairPage() {
  return <Pairing />;
}
