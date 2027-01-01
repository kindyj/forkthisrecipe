import { Heading, LoadProblem, Paragraph, TextLink } from '@/ui';
import { AllowanceLine, useAllowance } from './allowance-line';
import { BetaTesters } from './beta-testers';

/** How many imports the member has left and, for an admin, who has the larger allowance and the ways to the recreations and the hidden pages. */
export function AllowanceSection() {
  const { allowance, problem, reload } = useAllowance();
  return (
    <>
      <Heading>Imports</Heading>
      {problem && <LoadProblem words={problem} onRetry={() => void reload()} />}
      <AllowanceLine allowance={allowance} />
      <Paragraph>
        Reading a recipe from a link, from pictures or from text uses one import. So does having one
        written for a dish, describing a change when you log a cooking, and checking a version.
        Typing a recipe by hand uses none.
      </Paragraph>
      {allowance?.tier === 'admin' && (
        <>
          <BetaTesters />
          <Heading>Recreations</Heading>
          <TextLink href="/recreations">All recreations on the site</TextLink>
          <Heading>Hidden pages</Heading>
          <TextLink href="/hidden-sources">Pages hidden by a removal request</TextLink>
        </>
      )}
    </>
  );
}
