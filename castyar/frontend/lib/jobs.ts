export interface JobOption {
  value: string;
  label: string;
}
export interface JobFilters {
  group: string;
  type: string;
  city: string;
  gender: string;
  age: string;
  experience: string;
}
export interface JobCall {
  attendance?: boolean;
  id: number;
  title: string;
  group: string;
  type: string;
  city: string;
  gender: string;
  ages: string[];
  experience: string;
  image: string;
  remainingDays: number;
  closesOn: string;
  sample: boolean;
  recommended: boolean;
  invited?: boolean;
  applicationStatus?: string;
}
export interface JobResults {
  items: JobCall[];
  filters: JobFilters;
  personal: JobFilters & { groups: string[]; incomplete: boolean };
  options: {
    groups: JobOption[];
    types: JobOption[];
    cities: JobOption[];
    genders: JobOption[];
    ages: JobOption[];
    experience: JobOption[];
  };
  total: number;
  hasMore: boolean;
  mode: "all" | "mine";
}
export interface JobApplication {
  id: number;
  createdAt: string;
}
export interface JobDetail extends JobCall {
  organizer: string;
  description: string;
  requirements: string;
  application: JobApplication | null;
  requiresPlan: boolean;
  workflow: CallWorkflow;
}
export interface CallField {
  key: string;
  title: string;
  type: "image" | "video" | "audio" | "text" | "file" | "link";
  hint: string;
  min: number;
  max: number;
  maxWords?: number;
  maxDuration?: number;
}
export interface CallPayload {
  values: Record<string, string>;
  files: Record<string, import("./types").Media[]>;
  consent: boolean;
}
export interface CallWorkflow {
  submittedPayload?: CallPayload;
  project: string;
  schema: {
    attendance: boolean;
    fee: number;
    note: string;
    fields: CallField[];
  };
  invited: boolean;
  canSend: boolean;
  payload: CallPayload;
  version: number;
  status: string;
  revised: boolean;
  revisionKey: string;
  events: {
    id: number;
    kind: string;
    message: string;
    actor: string;
    createdAt: string;
  }[];
}
export const blankJobFilters = (): JobFilters => ({
  group: "",
  type: "",
  city: "",
  gender: "",
  age: "",
  experience: "",
});
