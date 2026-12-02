export default async function seedStorefront(client) {
  await client.query('BEGIN');
  await client.query(
    `INSERT INTO "StorefrontProduct" ("sku", "name", "unitPriceCents", "currency", "stock")
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT ("sku") DO NOTHING`,
    ['ORANGE-BIKE-LIGHT', 'Orange bike light', 2400, 'USD', 8],
  );
  await client.query('COMMIT');
}
