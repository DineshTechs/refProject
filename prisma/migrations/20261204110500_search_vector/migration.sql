-- Full-text search for products.
-- A trigger maintains "searchVector" (Prisma does not model generated columns,
-- so a trigger keeps `prisma migrate diff` clean). The 'simple' configuration
-- is used because content mixes English and Hindi.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE OR REPLACE FUNCTION product_search_vector_update() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW."searchVector" :=
    setweight(to_tsvector('simple', coalesce(NEW."title", '')), 'A') ||
    setweight(to_tsvector('simple', coalesce(NEW."brand", '') || ' ' || coalesce(NEW."asin", '') || ' ' || coalesce(NEW."model", '')), 'A') ||
    setweight(to_tsvector('simple', coalesce(NEW."sourceTitle", '')), 'B') ||
    setweight(to_tsvector('simple', coalesce(NEW."shortDescription", '')), 'C') ||
    setweight(to_tsvector('simple', array_to_string(NEW."relatedSearchTerms", ' ')), 'C');
  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS product_search_vector_trigger ON "Product";
CREATE TRIGGER product_search_vector_trigger
  BEFORE INSERT OR UPDATE OF "title", "brand", "asin", "model", "sourceTitle", "shortDescription", "relatedSearchTerms"
  ON "Product" FOR EACH ROW EXECUTE FUNCTION product_search_vector_update();

CREATE INDEX "Product_searchVector_idx" ON "Product" USING GIN ("searchVector");
CREATE INDEX "Product_title_trgm_idx" ON "Product" USING GIN ("title" gin_trgm_ops);
