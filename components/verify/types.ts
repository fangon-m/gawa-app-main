// Shared draft state carried across all steps of the verify wizard.
// Each step reads/writes its own slice and persists it to Supabase on
// "Continue" (not waiting for a final submit step, since that step isn't
// built yet — this way progress isn't lost if the user backs out early).

export type VerifyDraft = {
  firstName: string;
  middleName: string;
  lastName: string;
  birthDate: string; // stored as YYYY-MM-DD for easy Supabase date column mapping
  region: string;
  province: string;
  municipality: string;
  barangay: string;
  completeAddress: string;

  email: string;
  phone: string;

  governmentIdType: string;
  frontImageUri: string | null;
  backImageUri: string | null;
  selfieImageUri: string | null;
};

export const EMPTY_DRAFT: VerifyDraft = {
  firstName: "",
  middleName: "",
  lastName: "",
  birthDate: "",
  region: "",
  province: "",
  municipality: "",
  barangay: "",
  completeAddress: "",
  email: "",
  phone: "",
  governmentIdType: "",
  frontImageUri: null,
  backImageUri: null,
  selfieImageUri: null,
};