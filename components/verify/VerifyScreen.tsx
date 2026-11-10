import { useState } from "react";
import { StyleSheet, View, useWindowDimensions } from "react-native";
import { router } from "expo-router";
import VerifyStepper from "./VerifyStepper";
import PersonalInfoStep from "./PersonalInfoStep";
import ContactVerificationStep from "./ContactVerificationStep";
import IdVerificationStep from "./IdVerificationStep";
import ReviewSubmitStep from "./ReviewSubmitStep";
import { EMPTY_DRAFT, type VerifyDraft } from "./types";

const BG = "#FFFFFF";

export default function VerifyScreen() {
  const { width } = useWindowDimensions();
  const scale = Math.min(Math.max(width / 390, 0.88), 1.15);

  const [step, setStep] = useState(1);
  const [draft, setDraft] = useState<VerifyDraft>(EMPTY_DRAFT);

  const updateDraft = (patch: Partial<VerifyDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
  };

  const handleSubmitted = () => {
    router.back();
  };

  return (
    <View style={styles.container}>
      <VerifyStepper currentStep={step} scale={scale} />

      {step === 1 && (
        <PersonalInfoStep
          draft={draft}
          onUpdate={updateDraft}
          onNext={() => setStep(2)}
          scale={scale}
        />
      )}

      {step === 2 && (
        <ContactVerificationStep
          draft={draft}
          onUpdate={updateDraft}
          onNext={() => setStep(3)}
          onBack={() => setStep(1)}
          scale={scale}
        />
      )}

      {step === 3 && (
        <IdVerificationStep
          draft={draft}
          onUpdate={updateDraft}
          onNext={() => setStep(4)}
          onBack={() => setStep(2)}
          scale={scale}
        />
      )}

      {step === 4 && (
        <ReviewSubmitStep
          draft={draft}
          onBack={() => setStep(3)}
          onSubmitted={handleSubmitted}
          scale={scale}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: BG,
  },
});