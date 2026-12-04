import { redirect } from "next/navigation";

// Manual creation uses the importer with the manual-details panel open, so
// every product still gets an ASIN, an affiliate link and duplicate checks.
export default function NewProductPage() {
  redirect("/admin/import?manual=1");
}
