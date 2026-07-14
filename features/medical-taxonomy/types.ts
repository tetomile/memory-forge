import type { z } from "zod";
import {
  medicalTaxonomyAssignmentSourceSchema,
  medicalTaxonomyReviewStatusSchema,
} from "@/features/medical-taxonomy/schema";

export type MedicalTaxonomyAssignmentSource = z.infer<typeof medicalTaxonomyAssignmentSourceSchema>;
export type MedicalTaxonomyReviewStatus = z.infer<typeof medicalTaxonomyReviewStatusSchema>;
