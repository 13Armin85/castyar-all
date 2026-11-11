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
}
export const blankJobFilters = (): JobFilters => ({
  group: "",
  type: "",
  city: "",
  gender: "",
  age: "",
  experience: "",
});
