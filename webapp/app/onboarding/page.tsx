import type { Metadata } from "next";
import { OnboardingPage } from "../../components/onboarding-page";

export const metadata: Metadata = { title: "Privacy promise" };

export default function Onboarding() { return <OnboardingPage />; }
