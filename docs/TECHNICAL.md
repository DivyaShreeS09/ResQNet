# Technical notes

## Access control

- Every permission comes from a role held for an area. A role for a district also covers the areas inside it.
- A role takes effect only after a second administrator confirms it. Nobody can confirm a role they hold or created.
- The API checks token, permission and area on each request. PostgreSQL row-level security checks area again.
- A system administrator manages accounts, areas and sources, but has no authority over reports, incidents or stock.
- A record outside the caller's area returns 404, not 403, so its existence is not revealed.
- Public pages read only from views that hold verified, licence-cleared records. Public report positions are rounded to about 1 km and carry no text or phone number.
- What-if results are stored in a separate schema and cannot become operational records.

## Imported data

- Every record keeps its source, observation time, retrieval time, verification state and licence state. Rejected rows go to quarantine with a reason.
- Original readings cannot be changed or deleted through the application. Quality results are stored separately, and doubtful readings are flagged, not corrected.
- The gauge files contain no government station number. Stations get a provisional number, and each reading links to the version of the station in the file that supplied it. Possible duplicate stations are listed for review and never merged automatically.
- If the publisher changes or withdraws a reading, the earlier value is kept and the change is queued for review.
- Gauge files contain no zero-rainfall rows, so dry weather and a silent gauge look the same.
- Refreshing uses strict TLS, conditional requests and the portal's requested 10-second delay. It runs by hand; no source is switched on.

## Satellite studies

Scripts: `scripts/science`. The Python scripts run in the image built from `infra/science/Dockerfile` or the official GDAL image. Inputs come from the [Planetary Computer](https://planetarycomputer.microsoft.com/api/stac/v1) and the [Copernicus DEM](https://registry.opendata.aws/copernicus-dem/).

**Chennai floods, 2015.** New open water in Sentinel-1 radar images at 20 m, compared with 19 October 2015. "Agreement" is with a UNOSAT analysis of the same images, which is not ground truth.

| Date | New open water | Agreement |
|---|---|---|
| 12 November | 6,316 ha | Precision 0.71, recall 0.39 |
| 24 November | 13,328 ha | Precision 0.78, recall 0.63 |
| 6 December | 11,263 ha | No reference |
| 18 December | 9,819 ha | No reference |

These areas include lakes that fill normally and wet fields. Water between buildings is mostly missed, so they are not flooded area and must not be used to judge impact.

**Reservoirs.** Water area in hectares from Sentinel-2.

| Reservoir | 11 May 2018 | 11 May 2019 | 15 June 2019 |
|---|---|---|---|
| Red Hills | 1,556 | 412 | 9 |
| Cholavaram | 332 | 14 | 9 |
| Chembarambakkam | 1,518 | 531 | 316 |

The Red Hills figure for June 2019 may be too low: a dark area in the image was not counted. Poondi is missing because no outline was matched.

## Models

- **No flood prediction model exists.** No dated, located flood records with suitable terms were found.
- A test of filling gaps in river records gained only 1 to 3% over a straight line, so the model is not used.
- The assistant uses `qwen3:8b` through Ollama. The server rejects an answer if a citation does not exist or a number is not in the cited record. It cannot check that the wording follows from the record, so the record is shown beside each sentence.

## Load test

`scripts/load-test.mts` runs a private copy of the API against a local database. Previous result on one laptop, up to 50 users: no failures, slowest 95th percentile 323 ms.
