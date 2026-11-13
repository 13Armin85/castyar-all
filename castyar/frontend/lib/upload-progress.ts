export interface UploadState {
  file: File;
  kind: string;
  percent: number;
  processing: boolean;
}

const empty: UploadState[] = [];
let active = empty;
const listeners = new Set<() => void>();
export const subscribeUploads = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
export const getUploads = () => active;
export const getServerUploads = () => empty;

export function trackUpload(file: File, kind: string) {
  let state: UploadState = { file, kind, percent: 0, processing: false };
  active = [...active, state];
  const emit = () => listeners.forEach((listener) => listener());
  emit();
  return {
    progress(loaded: number, total: number) {
      const next = { ...state, percent: total > 0 ? Math.min(99, Math.round(loaded / total * 100)) : 0, processing: total > 0 && loaded >= total };
      active = active.map((item) => item === state ? next : item);
      state = next;
      emit();
    },
    finish() {
      active = active.filter((item) => item !== state);
      emit();
    },
  };
}
