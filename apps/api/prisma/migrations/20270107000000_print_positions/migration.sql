-- The print and embroidery position of the T&A reports, for jobs imported before the import kept it. Planning gets it as a proposal by part.
UPDATE "Style" s SET "sourceMetadata" = jsonb_set(s."sourceMetadata", '{factoryFiles}', (s."sourceMetadata"->'factoryFiles') || jsonb_strip_nulls(jsonb_build_object('printPos', r.print, 'embPos', r.emb)))
FROM (
  SELECT DISTINCT ON (x->>'key') x->>'key' AS key, x->>'printPos' AS print, x->>'embPos' AS emb
  FROM "FactoryFile" f, jsonb_array_elements(CASE WHEN jsonb_typeof(f.data) = 'array' THEN f.data ELSE '[]' END) x
  WHERE f.kind IN ('TNA', 'TNA_MONTHS') AND (x->>'printPos' IS NOT NULL OR x->>'embPos' IS NOT NULL) ORDER BY x->>'key', f.kind
) r
WHERE s.id = 'ff_s_' || replace(r.key, '|', '_') AND jsonb_typeof(s."sourceMetadata"->'factoryFiles') = 'object';
