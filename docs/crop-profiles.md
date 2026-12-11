# Initial crop profiles

The catalog is version 1 and the model is `criteria-v1`.
It supports a prototype assessment of general open-field conditions. The local
calendar is a separately sourced plot input. No Algerian planting calendar is
inferred from a region name.

| Crop ID | Preferred temperature, C | Preferred pH | Minimum modeled growing days |
|---|---|---|---|
| tomato | 18 to 25 | 5 to 7 | 135 |
| potato | 18 to 20 | 5 to 5.5 | 105 |
| wheat | 15 to 20 | 5.5 to 7.5 | 100 |

The tomato preferences come from the irrigation agronomy guide's tomato
section. [Ministry of Agriculture irrigation agronomy guide](https://www.moa.gov.et/wp-content/uploads/2024/11/201109_Guideline-on-Irrigation-Agronomy-compressed.pdf)

The potato temperature and pH preferences follow FAO's potato production
guidance. This is a narrow preferred band for this profile; observations outside
it trigger conditional review. [FAO potato guidance](https://www.fao.org/4/i1127e/i1127e.pdf)

Tomato and potato minimum durations use the lower ends of the generic FAO
growing-period ranges. The service treats these as prototype planning limits.
Actual duration depends on cultivar and local conditions.
[FAO crop water needs](https://www.fao.org/4/s2022e/s2022e07.htm)

Wheat temperature preferences and the 100-day minimum refer to the spring-type
profile. Winter wheat needs its own duration and seasonal assessment.
[FAO GAEZ wheat profile](https://s3.eu-west-1.amazonaws.com/data.gaezdev.aws.fao.org/crop_profiles/GAEZ_Crop_profile_wheat.pdf)

Wheat pH preferences use the range in FAO's wheat management guidance.
[FAO wheat problem description and solutions](https://www.fao.org/4/X8234E/x8234e08.htm)

All three profiles assume well-drained conditions. The service flags waterlogging
for review. It uses a supplied period mean temperature, which cannot reveal
individual frost or heat episodes. Drainage, soil pH, local calendars and a
period mean temperature provide only the implemented subset of crop suitability.

The source values above were checked on 11 December 2026. Site-specific
agronomic review is still required for Algerian production conditions.
Changes to profile values must increment their version; changes to scoring
must increment the model version. Persisted assessments preserve the values
used in their criterion explanations and snapshots.

## Shared irrigation-stage defaults

The daily generator and seasonal estimator use the following generic sown-crop
schedule. Each array follows initial, development, mid-season and late-season
order.

| Crop | Stage days | Stage Kc |
|---|---|---|
| tomato | 30, 40, 40, 25 | 0.45, 0.75, 1.15, 0.80 |
| potato | 25, 30, 30, 20 | 0.45, 0.75, 1.15, 0.85 |
| wheat | 15, 25, 50, 30 | 0.35, 0.75, 1.15, 0.45 |

These defaults use stage-average coefficients and the shorter example cycles.
Managers can replace active-planting schedules with reviewed local values.
The 120-day wheat water schedule is longer than the recommendation profile's
100-day minimum planning criterion. Periods below 120 days therefore have no
default full-cycle wheat water estimate.
[FAO growth stages and crop factors, tables 7 and 8](https://www.fao.org/4/s2022e/s2022e07.htm)
