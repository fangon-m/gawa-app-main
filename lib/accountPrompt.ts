export type AccountPrompt = {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
};

type PromptListener = (prompt: AccountPrompt | null) => void;

let promptListener: PromptListener | null = null;
let promptResolver: ((confirmed: boolean) => void) | null = null;

export function subscribeToAccountPrompt(listener: PromptListener) {
  promptListener = listener;
  return () => {
    if (promptListener === listener) {
      promptListener = null;
    }
  };
}

export function requestAccountPrompt(prompt: AccountPrompt): Promise<boolean> {
  return new Promise((resolve) => {
    promptResolver = resolve;
    promptListener?.(prompt);
  });
}

export function resolveAccountPrompt(confirmed: boolean) {
  promptListener?.(null);
  promptResolver?.(confirmed);
  promptResolver = null;
}
