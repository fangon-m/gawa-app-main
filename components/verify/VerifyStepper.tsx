import { StyleSheet, Text, View } from "react-native";

const ORANGE = "#E87B3E";
const INACTIVE_BAR = "#E5E5E5";
const INACTIVE_LABEL = "#ABABAB";

const STEPS = ["Personal Information", "Contact Verification", "ID Verification", "Review & Submit"];

export default function VerifyStepper({
  currentStep,
  scale,
}: {
  currentStep: number; // 1-indexed
  scale: number;
}) {
  const styles = createStyles(scale);

  return (
    <View style={styles.container}>
      {STEPS.map((label, index) => {
        const stepNumber = index + 1;
        const isActiveOrPast = stepNumber <= currentStep;
        const isCurrent = stepNumber === currentStep;

        return (
          <View key={label} style={styles.stepWrapper}>
            <View style={[styles.bar, isActiveOrPast ? styles.barActive : styles.barInactive]} />
            <Text
              style={[styles.label, isCurrent ? styles.labelActive : styles.labelInactive]}
              numberOfLines={1}
            >
              {label}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

function createStyles(scale: number) {
  return StyleSheet.create({
    container: {
      flexDirection: "row",
      paddingHorizontal: Math.round(16 * scale),
      paddingTop: Math.round(56 * scale),
      paddingBottom: Math.round(4 * scale),
      gap: Math.round(4 * scale),
    },
    stepWrapper: {
      flex: 1,
      alignItems: "center",
      gap: Math.round(4 * scale),
    },
    bar: {
      height: Math.round(4 * scale),
      borderRadius: Math.round(2 * scale),
      width: "100%",
    },
    barActive: {
      backgroundColor: ORANGE,
    },
    barInactive: {
      backgroundColor: INACTIVE_BAR,
    },
    label: {
      fontSize: Math.round(8 * scale),
      textAlign: "center",
    },
    labelActive: {
      color: ORANGE,
      fontWeight: "600",
    },
    labelInactive: {
      color: INACTIVE_LABEL,
    },
  });
}