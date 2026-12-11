export const cropModelVersion = "criteria-v1";
export const cropCatalog = [
  {
    cropId: "tomato",
    name: "Tomato",
    version: "1",
    productionSystem: "open_field",
    temperature: [18, 25],
    ph: [5, 7],
    minimumDays: 135,
    sources: [
      "https://www.moa.gov.et/wp-content/uploads/2024/11/201109_Guideline-on-Irrigation-Agronomy-compressed.pdf",
      "https://www.fao.org/4/s2022e/s2022e07.htm",
    ],
    assumptions: [
      "General open-field profile; cultivar and local calendar require review.",
    ],
  },
  {
    cropId: "potato",
    name: "Potato",
    version: "1",
    productionSystem: "open_field",
    temperature: [18, 20],
    ph: [5, 5.5],
    minimumDays: 105,
    sources: [
      "https://www.fao.org/4/i1127e/i1127e.pdf",
      "https://www.fao.org/4/s2022e/s2022e07.htm",
    ],
    assumptions: [
      "Preferred pH follows the FAO potato profile; values outside it require local review.",
    ],
  },
  {
    cropId: "wheat",
    name: "Wheat (spring-type profile)",
    version: "1",
    productionSystem: "open_field",
    temperature: [15, 20],
    ph: [5.5, 7.5],
    minimumDays: 100,
    sources: [
      "https://s3.eu-west-1.amazonaws.com/data.gaezdev.aws.fao.org/crop_profiles/GAEZ_Crop_profile_wheat.pdf",
      "https://www.fao.org/4/X8234E/x8234e08.htm",
    ],
    assumptions: [
      "Spring-type wheat duration; winter wheat requires a separate profile.",
    ],
  },
] as const;
