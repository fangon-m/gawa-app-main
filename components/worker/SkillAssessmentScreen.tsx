import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  DeviceEventEmitter,
  Image,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { ArrowLeft, Clock3 } from "lucide-react-native";
import { getSupabaseClient } from "../../lib/supabase";

const ORANGE = "#E87B3E";
const NAVY = "#282C3E";
const TEXT_DARK = "#1A1A1A";
const TEXT_MUTED = "#7A7F8C";

type Assessment = {
  assessment_id: string;
  title: string;
  description: string | null;
  time_limit_minutes: number;
};

type AssessmentQuestion = {
  position: number;
  question_id: string;
  part_no: number;
  category: string;
  question: string;
  choices: { choice_id: string; text: string }[];
};

type AssessmentResult = {
  passed: boolean;
  correct: number;
  total: number;
  score_percent: number;
  passing_percent: number;
};

type Phase = "loading" | "intro" | "quiz" | "submitting" | "result" | "blocked";

export default function SkillAssessmentScreen() {
  const params = useLocalSearchParams<{ skillId?: string; skillName?: string }>();
  const skillId = Array.isArray(params.skillId) ? params.skillId[0] : params.skillId;
  const skillName = Array.isArray(params.skillName) ? params.skillName[0] : params.skillName;
  const [assessment, setAssessment] = useState<Assessment | null>(null);
  const [phase, setPhase] = useState<Phase>("loading");
  const [questions, setQuestions] = useState<AssessmentQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [attemptId, setAttemptId] = useState<string | null>(null);
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const [cooldownUntil, setCooldownUntil] = useState<number | null>(null);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const [deadlineTimestamp, setDeadlineTimestamp] = useState<number | null>(null);
  const [result, setResult] = useState<AssessmentResult | null>(null);
  const [message, setMessage] = useState("");
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [showUnansweredModal, setShowUnansweredModal] = useState(false);
  const [pendingNavigationRoute, setPendingNavigationRoute] = useState<string | null>(null);
  const [cancelError, setCancelError] = useState("");
  const [isCancelling, setIsCancelling] = useState(false);
  const submitting = useRef(false);
  const submitRef = useRef<() => void>(() => undefined);

  useEffect(() => {
    let isMounted = true;

    const loadAssessment = async () => {
      if (!skillId) {
        setMessage("This assessment could not be opened.");
        setPhase("blocked");
        return;
      }

      try {
        const supabase = getSupabaseClient();
        const { data, error } = await supabase
          .from("skill_assessments")
          .select("assessment_id, title, description, time_limit_minutes")
          .eq("skill_id", skillId)
          .eq("is_active", true)
          .maybeSingle();

        if (error) throw error;
        if (!data) {
          setMessage("There is no active assessment for this skill yet.");
          if (isMounted) setPhase("blocked");
          return;
        }

        const { data: status, error: statusError } = await supabase
          .from("user_assessment_status")
          .select("next_attempt_at")
          .eq("assessment_id", data.assessment_id)
          .maybeSingle();
        if (statusError) throw statusError;

        const nextAttemptTime = status?.next_attempt_at
          ? new Date(status.next_attempt_at).getTime()
          : null;
        if (isMounted) {
          if (nextAttemptTime !== null && Number.isFinite(nextAttemptTime) && nextAttemptTime > Date.now()) {
            setCooldownUntil(nextAttemptTime);
            setCooldownSeconds(Math.ceil((nextAttemptTime - Date.now()) / 1000));
          }
          setAssessment(data as Assessment);
          setPhase("intro");
        }
      } catch (error) {
        console.error("Failed to load skill assessment:", error);
        if (isMounted) {
          setMessage("We couldn't load this assessment. Check your connection and try again.");
          setPhase("blocked");
        }
      }
    };

    loadAssessment();
    return () => {
      isMounted = false;
    };
  }, [skillId]);

  useEffect(() => {
    if (cooldownUntil === null) return;

    const updateCooldown = () => {
      const seconds = Math.max(0, Math.ceil((cooldownUntil - Date.now()) / 1000));
      setCooldownSeconds(seconds);
      if (seconds === 0) setCooldownUntil(null);
    };
    const timer = setInterval(updateCooldown, 1000);
    updateCooldown();

    return () => clearInterval(timer);
  }, [cooldownUntil]);

  useEffect(() => {
    const subscription = DeviceEventEmitter.addListener(
      "worker-assessment-navigation",
      (route: string) => {
        if (phase === "submitting") return;
        if (phase === "quiz" && attemptId) {
          setPendingNavigationRoute(route);
          setCancelError("");
          setShowCancelModal(true);
          return;
        }
        router.replace(route as never);
      },
    );

    return () => subscription.remove();
  }, [attemptId, phase]);

  const submitAssessment = async () => {
    if (!attemptId || submitting.current) return;
    submitting.current = true;
    setPhase("submitting");
    setMessage("");

    try {
      const { data, error } = await getSupabaseClient().rpc("submit_assessment_attempt", {
        p_attempt_id: attemptId,
        p_answers: Object.entries(answers).map(([question_id, choice_id]) => ({
          question_id,
          choice_id,
        })),
      });
      if (error) throw error;
      setResult(data as AssessmentResult);
      setShowCancelModal(false);
      setPhase("result");
    } catch (error) {
      console.error("Failed to submit skill assessment:", error);
      setMessage("Your answers weren't submitted. Try again while you still have this screen open.");
      setPhase("quiz");
      submitting.current = false;
    }
  };
  submitRef.current = submitAssessment;

  const handleSubmitPress = () => {
    const unansweredCount = questions.length - Object.keys(answers).length;
    if (unansweredCount > 0) {
      setShowUnansweredModal(true);
      return;
    }
    submitAssessment();
  };

  const cancelAssessment = async () => {
    if (!attemptId) {
      setShowCancelModal(false);
      router.back();
      return;
    }
    if (submitting.current) return;

    submitting.current = true;
    setIsCancelling(true);
    setCancelError("");
    setPhase("submitting");

    try {
      const { error } = await getSupabaseClient().rpc("submit_assessment_attempt", {
        p_attempt_id: attemptId,
        p_answers: [],
      });
      if (error) throw error;
      setShowCancelModal(false);
      const destination = pendingNavigationRoute;
      setPendingNavigationRoute(null);
      if (destination) router.replace(destination as never);
      else router.back();
    } catch (error) {
      console.error("Failed to cancel skill assessment:", error);
      setCancelError("The assessment could not be cancelled. Please try again.");
      setPhase("quiz");
      submitting.current = false;
      setIsCancelling(false);
    }
  };

  useEffect(() => {
    if (phase !== "quiz" || deadlineTimestamp === null) return;

    const updateRemainingTime = () => {
      const seconds = Math.max(0, Math.ceil((deadlineTimestamp - Date.now()) / 1000));
      setRemainingSeconds(seconds);
      if (seconds === 0) {
        clearInterval(timer);
        setTimeout(() => submitRef.current(), 0);
      }
    };
    const timer = setInterval(updateRemainingTime, 1000);
    updateRemainingTime();

    return () => clearInterval(timer);
  }, [phase, deadlineTimestamp]);

  const startAssessment = async () => {
    if (!assessment) return;
    setPhase("submitting");
    setMessage("");

    try {
      const supabase = getSupabaseClient();
      const { data: started, error: startError } = await supabase.rpc("start_assessment_attempt", {
        p_assessment_id: assessment.assessment_id,
      });
      if (startError) throw startError;

      if (started.status === "already_passed") {
        setMessage("You've already passed this assessment.");
        setPhase("blocked");
        return;
      }
      if (started.status === "cooldown") {
        const nextAttemptTime = new Date(started.next_attempt_at).getTime();
        if (!Number.isFinite(nextAttemptTime)) {
          throw new Error("Assessment retry time is unavailable.");
        }
        setCooldownUntil(nextAttemptTime);
        setCooldownSeconds(Math.max(0, Math.ceil((nextAttemptTime - Date.now()) / 1000)));
        setMessage("");
        setPhase("intro");
        return;
      }
      if (!started.attempt_id) throw new Error("Assessment attempt was not created.");

      const nextAttemptId = started.attempt_id as string;
      setAttemptId(nextAttemptId);
      const questionResponse = await supabase.rpc("get_attempt_questions", {
        p_attempt_id: nextAttemptId,
      });
      if (questionResponse.error) throw questionResponse.error;

      const loadedQuestions = (questionResponse.data?.questions ?? []) as AssessmentQuestion[];
      if (loadedQuestions.length === 0) throw new Error("This assessment has no questions.");

      const deadline = new Date(started.expires_at).getTime();
      if (!Number.isFinite(deadline)) throw new Error("Assessment expiry time is missing.");
      const secondsLeft = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setQuestions(loadedQuestions);
      setAnswers({});
      setDeadlineTimestamp(deadline);
      setRemainingSeconds(secondsLeft);
      setPhase("quiz");
    } catch (error) {
      console.error("Failed to start skill assessment:", error);
      setMessage("We couldn't start this assessment. Please try again.");
      setPhase("intro");
    }
  };

  const formatTime = (seconds: number) => {
    const minutes = Math.floor(seconds / 60).toString().padStart(2, "0");
    const remainder = (seconds % 60).toString().padStart(2, "0");
    return `${minutes}:${remainder}`;
  };

  const timeLimitSeconds = (assessment?.time_limit_minutes ?? 0) * 60;
  const cooldownMinutes = Math.ceil(cooldownSeconds / 60);
  const progress = timeLimitSeconds > 0
    ? Math.max(0, Math.min(1, remainingSeconds / timeLimitSeconds))
    : 0;
  const title = assessment?.title || skillName || "Skill Assessment";

  return (
    <View style={styles.container}>
      <View style={styles.fixedHeader}>
        {(phase === "quiz" || phase === "submitting") && attemptId && (
          <View style={styles.stickyTimer}>
            <View style={styles.timerRow}>
              <Text style={styles.timerLabel}>TIME REMAINING</Text>
              <Text style={[styles.timerValue, remainingSeconds <= 60 && styles.timerUrgent]}>
                {formatTime(remainingSeconds)}
              </Text>
            </View>
            <View style={styles.progressTrack}>
              <View style={[styles.progressFill, { width: `${progress * 100}%` }]} />
            </View>
          </View>
        )}
      </View>

      <ScrollView style={styles.scrollView} contentContainerStyle={styles.content}>
        {phase !== "result" && (
          <TouchableOpacity
            style={styles.backButton}
            onPress={() => {
              if (phase !== "quiz" || !attemptId) {
                router.back();
                return;
              }
              setPendingNavigationRoute(null);
              setCancelError("");
              setShowCancelModal(true);
            }}
            activeOpacity={0.8}
            disabled={phase === "submitting"}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <ArrowLeft size={18} color={TEXT_DARK} />
          </TouchableOpacity>
        )}

        {phase === "loading" || (phase === "submitting" && !attemptId) ? (
          <ActivityIndicator color={ORANGE} style={styles.loader} />
        ) : phase === "intro" ? (
          <>
            <Text style={styles.eyebrow}>SKILL ASSESSMENT</Text>
            <Text style={styles.title}>{title}</Text>
            <Text style={styles.description}>
              {assessment?.description || `Show what you know about ${skillName || "this trade"}.`}
            </Text>

            <View style={styles.timePanel}>
              <View style={styles.timeHeading}>
                <Clock3 size={19} color={ORANGE} />
                <Text style={styles.timeLabel}>TIME LIMIT</Text>
                <Text style={styles.timeValue}>
                  {formatTime((assessment?.time_limit_minutes ?? 0) * 60)}
                </Text>
              </View>
              <View style={styles.progressTrack}><View style={styles.progressFill} /></View>
              <Text style={styles.timeHint}>
                Complete the assessment within {assessment?.time_limit_minutes} minute
                {assessment?.time_limit_minutes === 1 ? "" : "s"}.
              </Text>
            </View>

            <View style={styles.instructionBlock}>
              <Text style={styles.sectionTitle}>Before you begin</Text>
              <View style={styles.numberedInstruction}>
                <Text style={styles.instructionNumber}>1.</Text>
                <Text style={styles.numberedInstructionCopy}>
                  You cannot exit the assessment once you start. Exiting will result in a failed attempt.
                </Text>
              </View>
              <View style={styles.numberedInstruction}>
                <Text style={styles.instructionNumber}>2.</Text>
                <Text style={styles.numberedInstructionCopy}>
                  You need 75% (19 out of 25) to pass. When you pass, the skill is added to your profile.
                </Text>
              </View>
              <View>
                <Text style={styles.instruction}>3. If you do not pass, you can try again:</Text>
                <View style={styles.retryList}>
                  <Text style={styles.retryInstruction}>- After your 1st try: wait 10 minutes</Text>
                  <Text style={styles.retryInstruction}>- After your 2nd try: wait 1 hour</Text>
                  <Text style={styles.retryInstruction}>- After your 3rd try and later: wait 24 hours</Text>
                </View>
              </View>
            </View>

            {!!message && <Text style={styles.errorText}>{message}</Text>}
            <TouchableOpacity
              style={[styles.primaryButton, cooldownSeconds > 0 && styles.disabledButton]}
              onPress={startAssessment}
              disabled={cooldownSeconds > 0}
              activeOpacity={0.85}
            >
              <Text style={styles.primaryButtonText}>
                {cooldownSeconds > 0
                  ? `Try again in ${cooldownMinutes} minute${cooldownMinutes === 1 ? "" : "s"}`
                  : "Start Assessment"}
              </Text>
            </TouchableOpacity>
          </>
        ) : phase === "quiz" || phase === "submitting" && attemptId ? (
          <>
            <Text style={styles.eyebrow}>{title}</Text>

            {questions.map((question, index) => (
              <View key={question.question_id} style={styles.questionBlock}>
                <Text style={styles.questionMeta}>
                  {`QUESTION ${index + 1} OF ${questions.length}  ·  ${question.category}`}
                </Text>
                <Text style={styles.questionText}>{question.question}</Text>
                <View style={styles.choices}>
                  {question.choices.map((choice) => {
                    const selected = answers[question.question_id] === choice.choice_id;
                    return (
                      <TouchableOpacity
                        key={choice.choice_id}
                        style={[styles.choice, selected && styles.choiceSelected]}
                        onPressIn={() => setAnswers((current) => ({
                          ...current,
                          [question.question_id]: choice.choice_id,
                        }))}
                        activeOpacity={0.8}
                        accessibilityRole="radio"
                        accessibilityState={{ selected }}
                      >
                        <View style={[styles.radio, selected && styles.radioSelected]} />
                        <Text style={[styles.choiceText, selected && styles.choiceTextSelected]}>{choice.text}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
            ))}
            {!!message && <Text style={styles.errorText}>{message}</Text>}
            <TouchableOpacity
              style={[styles.primaryButton, phase === "submitting" && styles.disabledButton]}
              onPress={handleSubmitPress}
              disabled={phase === "submitting"}
              activeOpacity={0.85}
            >
              <Text style={styles.primaryButtonText}>
                {phase === "submitting" ? "Submitting..." : "Submit Assessment"}
              </Text>
            </TouchableOpacity>
          </>
        ) : phase === "result" && result ? (
          <View style={styles.resultBlock}>
            <Text style={styles.eyebrow}>ASSESSMENT COMPLETE</Text>
            <Text style={styles.title}>{result.passed ? "You passed" : "Not passed this time"}</Text>
            <Text style={styles.score}>{Number(result.score_percent).toFixed(0)}%</Text>
            <Text style={styles.description}>
              {result.correct} of {result.total} correct. The passing score is {result.passing_percent}%.
            </Text>
            {result.passed && (
              <Text style={styles.description}>
                You can now browse jobs related to {skillName || "this skill"}.
              </Text>
            )}
            {!result.passed && (
              <Text style={styles.description}>
                Don&apos;t worry, you can try again after the cooldown period.
              </Text>
            )}
            {result.passed && (
              <Image
                source={require("../../assets/images/roles/all.png")}
                style={styles.passedIllustration}
                resizeMode="contain"
                accessibilityLabel="Assessment passed"
              />
            )}
            <TouchableOpacity style={styles.primaryButton} onPress={() => router.back()} activeOpacity={0.85}>
              <Text style={styles.primaryButtonText}>Done</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.resultBlock}>
            <Text style={styles.eyebrow}>SKILL ASSESSMENT</Text>
            <Text style={styles.title}>Assessment Unavailable</Text>
            <Text style={styles.description}>{message || "This assessment can't be opened right now."}</Text>
            <TouchableOpacity style={styles.primaryButton} onPress={() => router.back()} activeOpacity={0.85}>
              <Text style={styles.primaryButtonText}>Go Back</Text>
            </TouchableOpacity>
          </View>
        )}
      </ScrollView>

      <Modal
        visible={showUnansweredModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowUnansweredModal(false)}
      >
        <View style={styles.cancelModalOverlay}>
          <View style={styles.cancelModalCard}>
            <Text style={styles.cancelModalTitle}>Unanswered questions</Text>
            <Text style={styles.cancelModalMessage}>
              {`You have ${questions.length - Object.keys(answers).length} unanswered question${questions.length - Object.keys(answers).length === 1 ? "" : "s"}. They will count as incorrect if you submit now.`}
            </Text>
            <TouchableOpacity
              style={styles.cancelConfirmButton}
              onPress={() => {
                setShowUnansweredModal(false);
                submitAssessment();
              }}
              activeOpacity={0.85}
            >
              <Text style={styles.cancelConfirmText}>Submit Anyway</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.cancelKeepButton}
              onPress={() => setShowUnansweredModal(false)}
              activeOpacity={0.8}
            >
              <Text style={styles.cancelKeepText}>Review Answers</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <Modal
        visible={showCancelModal}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (phase !== "submitting") {
            setShowCancelModal(false);
            setPendingNavigationRoute(null);
          }
        }}
      >
        <View style={styles.cancelModalOverlay}>
          <View style={styles.cancelModalCard}>
            <Text style={styles.cancelModalTitle}>
              {attemptId ? "Cancel assessment?" : "Leave assessment?"}
            </Text>
            <Text style={styles.cancelModalMessage}>
              {attemptId
                ? "Your assessment will be cancelled and counted as 1 attempt. It will be recorded as a failed attempt."
                : "You have not started the assessment yet. Leaving now will not count as an attempt."}
            </Text>
            {!!cancelError && <Text style={styles.errorText}>{cancelError}</Text>}
            <TouchableOpacity
              style={[styles.cancelConfirmButton, phase === "submitting" && styles.disabledButton]}
              onPress={cancelAssessment}
              disabled={phase === "submitting"}
              activeOpacity={0.85}
            >
              <Text style={styles.cancelConfirmText}>
                {phase === "submitting"
                  ? isCancelling ? "Cancelling..." : "Submitting..."
                  : attemptId ? "Cancel Assessment" : "Leave Assessment"}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.cancelKeepButton}
              onPress={() => {
                setShowCancelModal(false);
                setPendingNavigationRoute(null);
              }}
              disabled={phase === "submitting"}
              activeOpacity={0.8}
            >
              <Text style={styles.cancelKeepText}>Keep Assessment</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#FFFFFF" },
  fixedHeader: { paddingHorizontal: 22, paddingTop: 20, backgroundColor: "#FFFFFF", zIndex: 1 },
  scrollView: { flex: 1 },
  content: { flexGrow: 1, paddingHorizontal: 22, paddingTop: 20, paddingBottom: 36 },
  backButton: { width: 40, height: 40, borderRadius: 20, borderWidth: 1, borderColor: "#D9DCE2", alignItems: "center", justifyContent: "center", alignSelf: "flex-start" },
  loader: { flex: 1, minHeight: 240 },
  eyebrow: { color: ORANGE, fontSize: 11, fontWeight: "800", letterSpacing: 0.8, marginTop: 24 },
  title: { color: TEXT_DARK, fontSize: 27, lineHeight: 34, fontWeight: "800", marginTop: 8 },
  description: { color: TEXT_MUTED, fontSize: 14, lineHeight: 21, marginTop: 8 },
  timePanel: { backgroundColor: "#FFF5EF", borderRadius: 10, padding: 16, marginTop: 24 },
  timeHeading: { flexDirection: "row", alignItems: "center", gap: 8 },
  timeLabel: { color: NAVY, fontSize: 12, fontWeight: "800", flex: 1 },
  timeValue: { color: ORANGE, fontSize: 19, fontWeight: "800", fontVariant: ["tabular-nums"] },
  progressTrack: { height: 7, borderRadius: 4, overflow: "hidden", backgroundColor: "#E7E8EB", marginTop: 12 },
  progressFill: { width: "100%", height: "100%", backgroundColor: ORANGE },
  timeHint: { color: TEXT_MUTED, fontSize: 12, marginTop: 8 },
  instructionBlock: { marginTop: 28, gap: 12 },
  sectionTitle: { color: TEXT_DARK, fontSize: 18, fontWeight: "800", marginBottom: 2 },
  instruction: { color: TEXT_DARK, fontSize: 14, lineHeight: 21 },
  numberedInstruction: { flexDirection: "row", alignItems: "flex-start" },
  instructionNumber: { width: 20, color: TEXT_DARK, fontSize: 14, lineHeight: 21 },
  numberedInstructionCopy: { flex: 1, color: TEXT_DARK, fontSize: 14, lineHeight: 21 },
  retryList: { marginLeft: 18, marginTop: 4, gap: 4 },
  retryInstruction: { color: TEXT_MUTED, fontSize: 13, lineHeight: 19 },
  stickyTimer: { paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: "#E7E8EB", marginBottom: 4 },
  primaryButton: { minHeight: 52, borderRadius: 8, backgroundColor: ORANGE, alignItems: "center", justifyContent: "center", marginTop: 26, paddingHorizontal: 18 },
  primaryButtonText: { color: "#FFFFFF", fontSize: 15, fontWeight: "800" },
  disabledButton: { opacity: 0.65 },
  errorText: { color: "#B42318", fontSize: 13, lineHeight: 19, marginTop: 16 },
  timerRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  timerLabel: { color: NAVY, fontSize: 12, fontWeight: "800" },
  timerValue: { color: ORANGE, fontSize: 20, fontWeight: "800", fontVariant: ["tabular-nums"] },
  timerUrgent: { color: "#B42318" },
  questionBlock: { paddingTop: 18, paddingBottom: 16, marginHorizontal: 8, marginBottom: 10, borderBottomWidth: 1, borderBottomColor: "#E7E8EB" },
  questionMeta: { color: ORANGE, fontSize: 10, fontWeight: "800" },
  questionText: { color: "#3F4655", fontSize: 15, lineHeight: 21, fontWeight: "600", marginTop: 7 },
  choices: { gap: 7, marginTop: 12, marginHorizontal: 4 },
  choice: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 9, paddingHorizontal: 10, paddingVertical: 8, borderWidth: 1, borderColor: "#D9DCE2", borderRadius: 8 },
  choiceSelected: { borderColor: ORANGE, backgroundColor: "#FFF5EF" },
  radio: { width: 17, height: 17, borderRadius: 9, borderWidth: 1.5, borderColor: "#9298A5" },
  radioSelected: { borderWidth: 5, borderColor: ORANGE },
  choiceText: { flex: 1, color: TEXT_DARK, fontSize: 13, lineHeight: 18 },
  choiceTextSelected: { fontWeight: "700" },
  resultBlock: { flex: 1, justifyContent: "center", paddingBottom: 28 },
  score: { color: ORANGE, fontSize: 52, fontWeight: "800", marginTop: 24 },
  passedIllustration: { width: 200, height: 180, alignSelf: "center", marginTop: 16 },
  cancelModalOverlay: { flex: 1, justifyContent: "center", alignItems: "center", paddingHorizontal: 22, backgroundColor: "rgba(16, 22, 38, 0.6)" },
  cancelModalCard: { width: "100%", maxWidth: 360, padding: 22, borderRadius: 12, backgroundColor: "#FFFFFF" },
  cancelModalTitle: { color: TEXT_DARK, fontSize: 19, fontWeight: "800", textAlign: "center" },
  cancelModalMessage: { color: TEXT_MUTED, fontSize: 14, lineHeight: 21, textAlign: "center", marginTop: 10 },
  cancelConfirmButton: { minHeight: 48, justifyContent: "center", alignItems: "center", paddingHorizontal: 16, marginTop: 20, borderRadius: 8, backgroundColor: ORANGE },
  cancelConfirmText: { color: "#FFFFFF", fontSize: 14, fontWeight: "800" },
  cancelKeepButton: { alignItems: "center", paddingVertical: 12, marginTop: 4 },
  cancelKeepText: { color: TEXT_MUTED, fontSize: 14, fontWeight: "700" },
});
