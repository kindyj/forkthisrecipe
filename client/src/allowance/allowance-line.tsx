import type { AiAllowance } from '@forkthisrecipe/shared';

import { useServices } from '@/services';
import { Quiet, useLoaded } from '@/ui';
import { allowanceWords } from './allowance-words';

/** The member's allowance, read again while the screen is looked at. */
export function useAllowance() {
  const { api } = useServices();
  const { loaded: allowance, problem, reload } = useLoaded(api.getAiAllowance);
  return { allowance, problem, reload };
}

/** What is left of the allowance, once it is known. */
export function AllowanceLine({ allowance }: { allowance: AiAllowance | undefined }) {
  const { device } = useServices();
  return allowance ? <Quiet>{allowanceWords(allowance, device)}</Quiet> : null;
}
