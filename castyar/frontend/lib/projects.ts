import type { CallPayload, CallWorkflow } from "./jobs";
export interface ProjectData {
  type: string;
  owner: string;
  ownerName: string;
  regNo: string;
  members: string;
  leader: string;
  documentId: number;
  name: string;
  summary: string;
  genre: string;
  city: string;
  province: string;
  start: string;
  end: string;
  desc: string;
  status: string;
  coverId: number;
}
export interface Project extends ProjectData {
  id: number;
  version: number;
  createdAt: string;
  callCount: number;
  applicationCount: number;
}
export interface SubmissionRule {
  on: boolean;
  required: boolean;
  dur: number;
  count: number;
  words: number;
  brief: string;
  script: string;
  orient: string;
}
export interface CastingData {
  projectId: number;
  role: string;
  title: string;
  desc: string;
  gender: string;
  ageMin: number;
  ageMax: number;
  looks: string[];
  skills: string[];
  voiceTone: string[];
  lang: string;
  coop: string;
  fee: string;
  exp: string;
  topic: string;
  subs: Record<string, SubmissionRule>;
  deadline: string;
  capacity: number;
  visibility: string;
  autoMsg: string;
  status: string;
}
export interface CastingCall extends CastingData {
  projectName?:string;
  projectCoverId?:number;
  id: number;
  version: number;
  daysLeft: number;
  views: number;
  applicationCount: number;
}
export interface Applicant {
  id: number;
  callId: number;
  profileId: number;
  name: string;
  city: string;
  age: number;
  height: string;
  bio: string;
  status: string;
  rating: number;
  note: string;
  version: number;
  createdAt: string;
  payload: CallPayload;
  events: CallWorkflow["events"];
  requests: {
    id: number;
    type: string;
    message: string;
    fieldKey: string;
    deadline: string;
    createdAt: string;
    completedAt: string | null;
  }[];
}
export interface Choice {
  id: string;
  title: string;
  icon: string;
  desc?: string;
  img?: string;
  active?: boolean;
}
export interface Role extends Choice {
  hint: string;
  subs: Record<string, Partial<SubmissionRule>>;
}
export interface ProjectConfig {
  types: Choice[];
  ownership: Choice[];
  genres: string[];
  submissionTypes: Record<
    string,
    { title: string; icon: string; desc: string }
  >;
  roleGroups: { title: string; roles: Role[] }[];
  statuses: Record<
    string,
    { title: string; tone: string; soft: string; chip: string }
  >;
  requestTypes: Choice[];
}
export const emptyProject = (): ProjectData => ({
  type: "",
  owner: "",
  ownerName: "",
  regNo: "",
  members: "",
  leader: "",
  documentId: 0,
  coverId: 0,
  name: "",
  summary: "",
  genre: "",
  city: "",
  province: "",
  start: "",
  end: "",
  desc: "",
  status: "active",
});
export const emptyCasting = (projectId = 0): CastingData => ({
  projectId,
  role: "",
  title: "",
  desc: "",
  gender: "فرقی ندارد",
  ageMin: 18,
  ageMax: 60,
  looks: [],
  skills: [],
  voiceTone: [],
  lang: "فارسی معیار",
  coop: "قراردادی",
  fee: "توافقی",
  exp: "فرقی ندارد",
  topic: "",
  subs: {},
  deadline: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
  capacity: 1,
  visibility: "public",
  autoMsg:
    "درخواست شما دریافت شد. در صورت انتخاب، از طریق همین پنل با شما تماس می‌گیریم.",
  status: "open",
});
export const projectBody = (p: ProjectData): ProjectData => {
  const {
    type,
    owner,
    ownerName,
    regNo,
    members,
    leader,
    documentId,
    coverId,
    name,
    summary,
    genre,
    city,
    province = "",
    start,
    end = "",
    desc,
    status,
  } = p;
  return {
    type,
    owner,
    ownerName,
    regNo,
    members,
    leader,
    documentId,
    coverId,
    name,
    summary,
    genre,
    city,
    province,
    start,
    end,
    desc,
    status,
  };
};
export const castingBody = (c: CastingData): CastingData => {
  const {
    projectId,
    role,
    title,
    desc,
    gender,
    ageMin,
    ageMax,
    looks,
    skills,
    voiceTone,
    lang,
    coop,
    fee,
    exp,
    topic,
    subs,
    deadline,
    capacity,
    visibility,
    autoMsg,
    status,
  } = c;
  return {
    projectId,
    role,
    title,
    desc,
    gender,
    ageMin,
    ageMax,
    looks,
    skills,
    voiceTone,
    lang,
    coop,
    fee,
    exp,
    topic,
    subs,
    deadline,
    capacity,
    visibility,
    autoMsg,
    status,
  };
};
