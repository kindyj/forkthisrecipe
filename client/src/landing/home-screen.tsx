import { RecipeBoxScreen } from '@/recipes';
import { useSessionStatus } from '@/services';
import { LandingScreen } from './landing-screen';

/** What is at `/` on the website: a member's recipe box, and for a visitor what the site is. */
export function HomeScreen() {
  return useSessionStatus() === 'signed_in' ? <RecipeBoxScreen /> : <LandingScreen />;
}
