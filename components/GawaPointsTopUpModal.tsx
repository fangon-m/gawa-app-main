import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import { X } from "lucide-react-native";
import QRCode from "react-native-qrcode-svg";
import { getSupabaseClient } from "../lib/supabase";

const ORANGE = "#E87B3E";
const SLATE = "#3F4C6B";
const TEXT_DARK = "#1A1A1A";
const TEXT_MUTED = "#7A7F8C";
const BORDER = "#D8DBE3";
const POINTS_ILLUSTRATION = require("../assets/images/illustrations/gawa-pts.png");
const SUCCESS_ILLUSTRATION = require("../assets/images/roles/all.png");
const PAYMENT_METHODS = ["GCash", "Maya", "Bank Transfer"] as const;

type PointsPack = {
  pack_id: string;
  display_name: string;
  points: number;
  price_php: number | string;
  cost_per_point: number | string;
};

export default function GawaPointsTopUpModal({
  visible,
  balance,
  onClose,
  onBalanceChange,
}: {
  visible: boolean;
  balance: number;
  onClose: () => void;
  onBalanceChange?: (balance: number) => void;
}) {
  const { width } = useWindowDimensions();
  const scale = Math.min(Math.max(width / 390, 0.88), 1.15);
  const styles = createStyles(scale);
  const [packs, setPacks] = useState<PointsPack[]>([]);
  const [selectedPackId, setSelectedPackId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [checkoutMessage, setCheckoutMessage] = useState<string | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<typeof PAYMENT_METHODS[number] | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [showSuccess, setShowSuccess] = useState(false);
  const [newBalance, setNewBalance] = useState(balance);

  useEffect(() => {
    if (!visible) return;

    let isActive = true;
    setIsLoading(true);
    setErrorMessage(null);
    setCheckoutMessage(null);
    setPaymentMethod(null);
    setSelectedPackId(null);
    setShowSuccess(false);

    const loadPacks = async () => {
      try {
        const { data, error } = await getSupabaseClient()
          .from("gawa_points_packs")
          .select("pack_id, display_name, points, price_php, cost_per_point")
          .eq("is_active", true)
          .order("sort_order", { ascending: true });
        if (error) throw error;
        if (isActive) setPacks((data ?? []) as PointsPack[]);
      } catch (error) {
        console.error("Failed to load GAWA Points packs:", error);
        if (isActive) setErrorMessage("Could not load GAWA Points packs.");
      } finally {
        if (isActive) setIsLoading(false);
      }
    };

    void loadPacks();
    return () => { isActive = false; };
  }, [visible]);

  const selectedPack = packs.find((pack) => pack.pack_id === selectedPackId) ?? null;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.modal}>
          <View style={styles.header}>
            <View style={styles.headerCopy}>
              <Text style={styles.title}>{paymentMethod ? "Payment Method" : "Top Up GAWA Points"}</Text>
              <Text style={styles.balance}>
                {showSuccess ? "Your GAWA Points are ready" : `Current balance: ${balance}`}
              </Text>
            </View>
            <TouchableOpacity
              style={styles.closeButton}
              activeOpacity={0.8}
              accessibilityLabel="Close GAWA Points packs"
              onPress={onClose}
            >
              <X size={18} color={TEXT_DARK} />
            </TouchableOpacity>
          </View>

          {!paymentMethod && !showSuccess && (
            <>
              <Image source={POINTS_ILLUSTRATION} style={styles.illustration} resizeMode="contain" />
              <Text style={styles.sectionTitle}>Choose a pack</Text>
            </>
          )}

          {!paymentMethod && !showSuccess && (
            isLoading ? (
            <ActivityIndicator color={ORANGE} style={styles.loading} />
            ) : errorMessage ? (
            <Text style={styles.message}>{errorMessage}</Text>
            ) : packs.length === 0 ? (
            <Text style={styles.message}>No GAWA Points packs are available right now.</Text>
            ) : (
            <View style={styles.packList}>
              {packs.map((pack) => (
                <TouchableOpacity
                  key={pack.pack_id}
                  style={[styles.packRow, selectedPackId === pack.pack_id && styles.packRowSelected]}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityState={{ selected: selectedPackId === pack.pack_id }}
                  onPress={() => {
                    setSelectedPackId(pack.pack_id);
                    setCheckoutMessage(null);
                  }}
                >
                  <View style={styles.packCopy}>
                    <Text style={styles.packName}>{pack.display_name}</Text>
                    <Text style={styles.packDetail}>{pack.points} points</Text>
                  </View>
                  <View style={styles.packPriceColumn}>
                    <Text style={styles.packPrice}>₱{Number(pack.price_php).toFixed(0)}</Text>
                    <Text style={styles.packUnit}>₱{Number(pack.cost_per_point).toFixed(2)} / point</Text>
                  </View>
                </TouchableOpacity>
              ))}
            </View>
            )
          )}

          {selectedPack && !paymentMethod && !showSuccess && (
            <TouchableOpacity
              style={styles.purchaseButton}
              activeOpacity={0.85}
              onPress={() => setPaymentMethod(PAYMENT_METHODS[0])}
            >
              <Text style={styles.purchaseButtonText}>Continue with {selectedPack.display_name}</Text>
            </TouchableOpacity>
          )}
          {selectedPack && paymentMethod && !showSuccess && (
            <View style={styles.paymentSection}>
              <View style={styles.paymentMethods}>
                {PAYMENT_METHODS.map((method) => (
                  <TouchableOpacity
                    key={method}
                    style={[styles.paymentMethod, paymentMethod === method && styles.paymentMethodSelected]}
                    onPress={() => setPaymentMethod(method)}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.paymentMethodText}>{method}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <Text style={styles.qrHint}>Scan this QR code to pay {`₱${Number(selectedPack.price_php).toFixed(0)}`}.</Text>
              <View style={styles.qrCode}>
                <QRCode
                  value={`gawa://top-up?pack=${selectedPack.pack_id}&method=${paymentMethod}&amount=${selectedPack.price_php}`}
                  size={Math.round(164 * scale)}
                  color={TEXT_DARK}
                  backgroundColor="#FFFFFF"
                />
              </View>
              <TouchableOpacity
                style={styles.purchaseButton}
                activeOpacity={0.85}
                disabled={isProcessing}
                onPress={async () => {
                  setIsProcessing(true);
                  setCheckoutMessage(null);
                  try {
                    const { data, error } = await getSupabaseClient().rpc("top_up_gawa_points", {
                      p_pack_id: selectedPack.pack_id,
                      p_payment_method: paymentMethod,
                    });
                    if (error) throw error;
                    const creditedBalance = Number(data?.[0]?.balance ?? balance + selectedPack.points);
                    setNewBalance(creditedBalance);
                    onBalanceChange?.(creditedBalance);
                    setShowSuccess(true);
                  } catch (error) {
                    console.error("Failed to top up GAWA Points:", error);
                    setCheckoutMessage(error instanceof Error ? error.message : "Could not complete the payment.");
                  } finally {
                    setIsProcessing(false);
                  }
                }}
              >
                {isProcessing ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.purchaseButtonText}>Proceed with {paymentMethod}</Text>}
              </TouchableOpacity>
            </View>
          )}
          {showSuccess && selectedPack && (
            <View style={styles.successContent}>
              <Image source={SUCCESS_ILLUSTRATION} style={styles.successIllustration} resizeMode="contain" />
              <Text style={styles.successTitle}>Top up successful</Text>
              <Text style={styles.successMessage}>
                {selectedPack.points} GAWA Points were added to your wallet. Your new balance is {newBalance} points.
              </Text>
              <TouchableOpacity style={styles.successButton} activeOpacity={0.85} onPress={onClose}>
                <Text style={styles.purchaseButtonText}>Explore GAWA</Text>
              </TouchableOpacity>
            </View>
          )}
          {checkoutMessage && <Text style={styles.checkoutMessage}>{checkoutMessage}</Text>}
        </View>
      </View>
    </Modal>
  );
}

function createStyles(scale: number) {
  return StyleSheet.create({
    overlay: { flex: 1, alignItems: "center", justifyContent: "center", padding: 22 * scale, backgroundColor: "rgba(20,24,32,0.5)" },
    modal: { width: "100%", maxWidth: 400, borderRadius: 16 * scale, backgroundColor: "#FFFFFF", padding: 20 * scale },
    header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 * scale },
    headerCopy: { flex: 1, gap: 4 * scale },
    title: { color: TEXT_DARK, fontSize: 17 * scale, fontWeight: "800" },
    balance: { color: TEXT_MUTED, fontSize: 12 * scale },
    closeButton: { width: 34 * scale, height: 34 * scale, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: BORDER, borderRadius: 17 * scale },
    illustration: { width: "100%", height: 128 * scale, marginTop: 2 * scale },
    sectionTitle: { color: TEXT_DARK, fontSize: 13 * scale, fontWeight: "700", marginBottom: 8 * scale },
    loading: { paddingVertical: 28 * scale },
    packList: { width: "100%" },
    packRow: { minHeight: 58 * scale, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 * scale, paddingHorizontal: 12 * scale, paddingVertical: 8 * scale, borderWidth: 1, borderColor: BORDER, borderRadius: 8, marginBottom: 8 * scale },
    packRowSelected: { borderColor: ORANGE, backgroundColor: "#FFF7F2" },
    packCopy: { flex: 1, gap: 3 * scale },
    packName: { color: TEXT_DARK, fontSize: 13 * scale, fontWeight: "700" },
    packDetail: { color: TEXT_MUTED, fontSize: 11 * scale },
    packPriceColumn: { alignItems: "flex-end", gap: 2 * scale },
    packPrice: { color: SLATE, fontSize: 14 * scale, fontWeight: "800" },
    packUnit: { color: TEXT_MUTED, fontSize: 10 * scale },
    message: { color: TEXT_MUTED, fontSize: 12 * scale, lineHeight: 18 * scale, paddingVertical: 12 * scale },
    purchaseButton: { minHeight: 44 * scale, alignItems: "center", justifyContent: "center", marginTop: 8 * scale, paddingHorizontal: 12 * scale, borderRadius: 8, backgroundColor: ORANGE },
    purchaseButtonText: { color: "#FFFFFF", fontSize: 12 * scale, fontWeight: "700", textAlign: "center" },
    successButton: { width: "100%", minHeight: 44 * scale, alignItems: "center", justifyContent: "center", marginTop: 16 * scale, paddingHorizontal: 12 * scale, borderRadius: 8, backgroundColor: ORANGE },
    checkoutMessage: { color: TEXT_MUTED, fontSize: 11 * scale, lineHeight: 16 * scale, textAlign: "center", marginTop: 8 * scale },
    paymentSection: { marginTop: 14 * scale },
    paymentMethods: { flexDirection: "row", gap: 8 * scale, marginBottom: 12 * scale },
    paymentMethod: { flex: 1, minHeight: 42 * scale, alignItems: "center", justifyContent: "center", paddingHorizontal: 6 * scale, borderWidth: 1, borderColor: BORDER, borderRadius: 8 },
    paymentMethodSelected: { borderColor: ORANGE, backgroundColor: "#FFF7F2" },
    paymentMethodText: { color: TEXT_DARK, fontSize: 12 * scale, fontWeight: "700" },
    qrHint: { color: TEXT_MUTED, fontSize: 11 * scale, lineHeight: 16 * scale, textAlign: "center", marginBottom: 10 * scale },
    qrCode: { alignSelf: "center", padding: 10 * scale, marginBottom: 10 * scale, backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: BORDER, borderRadius: 8 * scale },
    successContent: { alignItems: "center", paddingTop: 12 * scale },
    successIllustration: { width: "100%", height: 170 * scale, marginBottom: 4 * scale },
    successTitle: { color: TEXT_DARK, fontSize: 18 * scale, fontWeight: "800", textAlign: "center" },
    successMessage: { color: TEXT_MUTED, fontSize: 12 * scale, lineHeight: 18 * scale, textAlign: "center", marginTop: 8 * scale },
  });
}