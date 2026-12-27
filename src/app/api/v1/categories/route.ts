import { json } from "@/lib/api";
import { db } from "@/lib/db";
import { apiRoute } from "@/lib/public-api/keys";

export const dynamic = "force-dynamic";

/** GET /api/v1/categories — every active category, for matching categories and for the ids PATCH needs. */
export const GET = apiRoute(async () => {
  const data = await db.category.findMany({
    where: { isActive: true },
    orderBy: [{ position: "asc" }, { name: "asc" }],
    select: { id: true, name: true, slug: true, parentId: true, description: true, imageUrl: true },
  });
  return json({ data });
});
