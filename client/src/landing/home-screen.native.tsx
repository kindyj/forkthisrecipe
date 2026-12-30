import { SignInScreen } from '@/auth';
import { RecipeBoxScreen } from '@/recipes';
import { useSessionStatus } from '@/services';

/**
 * What is at `/` in the iPhone app: a member's recipe box, and signing in for anyone else. The page
 * that says what the site is, in `home-screen.tsx`, is for the website's visitors.
 */
export function HomeScreen() {
  return useSessionStatus() === 'signed_in' ? <RecipeBoxScreen /> : <SignInScreen />;
}
