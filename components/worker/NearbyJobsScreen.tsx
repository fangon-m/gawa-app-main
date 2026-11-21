import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { router } from "expo-router";
import { ArrowLeft, MapPin } from "lucide-react-native";
import * as Location from "expo-location";
import MapView, { Circle, Marker } from "react-native-maps";
import { getSupabaseClient } from "../../lib/supabase";
import { geocodeAddress } from "../../lib/geocoding";
import {
  filterJobsByAssessedTrades,
  filterJobsByMatchingTrades,
  getAssessedSkillNames,
} from "./workerJobMatching";

const ORANGE = "#E87B3E";
const NAVY = "#282C3E";
const TEXT_DARK = "#1A1A1A";
const TEXT_MUTED = "#7A7F8C";
const BORDER = "#D8DBE3";
const DISTANCE_OPTIONS = [5, 10, 15, 20] as const;
const MAX_DISTANCE_KM = 20;
const MAX_JOB_CANDIDATES = 100;
const MAX_VISIBLE_JOBS = 30;
type JobPost = {
  job_post_id: string;
  job_title: string | null;
  job_trades: string[] | null;
  service_type: string | null;
  job_address: string | null;
  job_latitude: number | null;
  job_longitude: number | null;
  budget: number | string | null;
  created_at: string | null;
};

type NearbyJob = JobPost & {
  latitude: number;
  longitude: number;
  distanceKm: number;
};

type Coordinates = {
  latitude: number;
  longitude: number;
};

type WorkerRole = "talent" | "contractor";

type NearbyJobGroup = {
  key: string;
  latitude: number;
  longitude: number;
  jobs: NearbyJob[];
};

function distanceInKilometers(from: Coordinates, to: Coordinates): number {
  const radians = (degrees: number) => degrees * (Math.PI / 180);
  const latitudeDifference = radians(to.latitude - from.latitude);
  const longitudeDifference = radians(to.longitude - from.longitude);
  const haversine =
    Math.sin(latitudeDifference / 2) ** 2 +
    Math.cos(radians(from.latitude)) *
      Math.cos(radians(to.latitude)) *
      Math.sin(longitudeDifference / 2) ** 2;

  return 6371 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
}

function regionForDistance(center: Coordinates, distanceKm: number) {
  const latitudeDelta = (distanceKm * 2.5) / 111;
  const longitudeDelta = latitudeDelta / Math.max(Math.cos((center.latitude * Math.PI) / 180), 0.2);

  return { ...center, latitudeDelta, longitudeDelta };
}

function formatBudget(value: number | string | null): string {
  if (value === null) return "Budget not specified";
  const amount = Number(value);
  return Number.isFinite(amount)
    ? `₱${amount.toLocaleString("en-PH", { maximumFractionDigits: 2 })}`
    : "Budget not specified";
}

function groupJobsByLocation(jobs: NearbyJob[]): NearbyJobGroup[] {
  const groups = new Map<string, NearbyJobGroup>();

  jobs.forEach((job) => {
    const key = `${job.latitude.toFixed(5)},${job.longitude.toFixed(5)}`;
    const group = groups.get(key);
    if (group) {
      group.jobs.push(job);
    } else {
      groups.set(key, {
        key,
        latitude: job.latitude,
        longitude: job.longitude,
        jobs: [job],
      });
    }
  });

  return Array.from(groups.values());
}

export default function NearbyJobsScreen({ role }: { role: WorkerRole }) {
  const styles = createStyles();
  const mapRef = useRef<MapView | null>(null);
  const [isMapReady, setIsMapReady] = useState(false);
  const [nearbyJobs, setNearbyJobs] = useState<NearbyJob[]>([]);
  const [nearbyLocation, setNearbyLocation] = useState<Coordinates | null>(null);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [distanceFilter, setDistanceFilter] = useState<number>(20);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [mapNotice, setMapNotice] = useState<string | null>(null);
  const [permissionBlocked, setPermissionBlocked] = useState(false);

  const loadNearbyJobs = useCallback(async () => {
    setIsLoading(true);
    setErrorMessage(null);
    setMapNotice(null);
    setPermissionBlocked(false);

    try {
      if (Platform.OS === "web") {
        setErrorMessage("Nearby maps are available in the mobile app.");
        return;
      }

      let permission = await Location.getForegroundPermissionsAsync();
      if (!permission.granted && permission.canAskAgain) {
        permission = await Location.requestForegroundPermissionsAsync();
      }
      if (!permission.granted) {
        setPermissionBlocked(!permission.canAskAgain);
        setErrorMessage(
          permission.canAskAgain
            ? "Location permission is needed to find nearby jobs."
            : "Location access is turned off. Enable it in Settings to find nearby jobs."
        );
        return;
      }

      const supabase = getSupabaseClient();
      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!user) {
        setErrorMessage("Sign in to find nearby jobs.");
        return;
      }

      const assessedSkillNames = await getAssessedSkillNames(user.id);
      const position =
        (await Location.getLastKnownPositionAsync({
          maxAge: 5 * 60 * 1000,
          requiredAccuracy: 500,
        })) ??
        (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
      const currentLocation = {
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
      };
      setNearbyLocation(currentLocation);

      const { data, error } = await supabase
        .from("job_posts")
        .select("job_post_id, job_title, job_trades, service_type, job_address, job_latitude, job_longitude, budget, created_at")
        .eq("job_status", "open")
        .eq("hiring_option", role)
        .order("created_at", { ascending: false })
        .limit(MAX_JOB_CANDIDATES);
      if (error) throw error;

      const locatedJobs: NearbyJob[] = [];
      let geocodingFailures = 0;
      let unlocatedAddresses = 0;
      const jobPosts = (data ?? []) as JobPost[];
      const eligibleJobs =
        role === "contractor"
          ? filterJobsByAssessedTrades(jobPosts, assessedSkillNames)
          : filterJobsByMatchingTrades(jobPosts, assessedSkillNames);
      const candidates = eligibleJobs.filter(
        (job) =>
          (Number.isFinite(job.job_latitude) && Number.isFinite(job.job_longitude)) ||
          Boolean(job.job_address?.trim())
      );
      for (const job of candidates) {
        if (locatedJobs.length >= MAX_VISIBLE_JOBS) break;
        const address = job.job_address?.trim();

        try {
          const geocoded =
            Number.isFinite(job.job_latitude) && Number.isFinite(job.job_longitude)
              ? { latitude: job.job_latitude!, longitude: job.job_longitude! }
              : address
                ? await geocodeAddress(address)
                : null;
          if (!geocoded) {
            unlocatedAddresses += 1;
            continue;
          }

          const distanceKm = distanceInKilometers(currentLocation, geocoded);
          if (distanceKm <= MAX_DISTANCE_KM) {
            locatedJobs.push({
              ...job,
              latitude: geocoded.latitude,
              longitude: geocoded.longitude,
              distanceKm,
            });
          }
        } catch (error) {
          geocodingFailures += 1;
          console.warn(`Could not locate job address for ${job.job_post_id}:`, error);
        }
      }

      if (data?.length === 0) {
        setMapNotice(`No open ${role} jobs with an address are available.`);
      } else if (eligibleJobs.length === 0) {
        setMapNotice(
          role === "contractor"
            ? "No open jobs match your assessed skills yet."
            : "No matching open jobs are available."
        );
      } else if (candidates.length === 0) {
        setMapNotice("Matching jobs do not have an address to place on the map.");
      } else if (locatedJobs.length === 0) {
        const allNeedAddressLookup = candidates.every(
          (job) => !Number.isFinite(job.job_latitude) || !Number.isFinite(job.job_longitude)
        );
        setMapNotice(
          allNeedAddressLookup && geocodingFailures + unlocatedAddresses > 0
            ? "No job pins found. Ask the client to set a map pin."
            : `No matching jobs with mappable addresses were found within ${MAX_DISTANCE_KM} km.`
        );
      }
      if (geocodingFailures > 0 || unlocatedAddresses > 0) {
        console.info("Nearby jobs location lookup summary:", {
          candidates: candidates.length,
          located: locatedJobs.length,
          addressesWithoutResults: unlocatedAddresses,
          geocodingFailures,
        });
      }

      locatedJobs.sort((first, second) => first.distanceKm - second.distanceKm);
      setNearbyJobs(locatedJobs.slice(0, MAX_VISIBLE_JOBS));
      setSelectedJobId(null);
    } catch (error) {
      console.error("Failed to load nearby jobs:", error);
      setErrorMessage(
        error instanceof Error ? error.message : "Could not find nearby jobs. Please try again."
      );
    } finally {
      setIsLoading(false);
    }
  }, [role]);

  useEffect(() => {
    loadNearbyJobs();
  }, [loadNearbyJobs]);

  useEffect(() => {
    if (!isMapReady || isLoading || !nearbyLocation) return;

    if (nearbyJobs.length === 0) {
      mapRef.current?.animateToRegion(regionForDistance(nearbyLocation, MAX_DISTANCE_KM), 250);
      return;
    }

    const coordinates = [nearbyLocation, ...nearbyJobs.map(({ latitude, longitude }) => ({ latitude, longitude }))];
    mapRef.current?.fitToCoordinates(coordinates, {
      edgePadding: { top: 36, right: 36, bottom: 36, left: 36 },
      animated: true,
    });
  }, [isLoading, isMapReady, nearbyJobs, nearbyLocation]);

  const openJobPost = async (jobPostId: string) => {
    try {
      const supabase = getSupabaseClient();
      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!user) {
        router.push("/login" as never);
        return;
      }

      const { data, error } = await supabase
        .from("id_verifications")
        .select("status")
        .eq("user_id", user.id);
      if (error) throw error;

      const verified = (data ?? []).some((row) => {
        const status = String(row.status ?? "").trim().toLowerCase();
        return status === "accepted" || status === "approved";
      });
      if (!verified) {
        Alert.alert("Identity verification required", "Verify your identity to view job details.", [
          { text: "Not now", style: "cancel" },
          { text: "Verify now", onPress: () => router.push("/verify" as never) },
        ]);
        return;
      }

      router.push({
        pathname: `/${role}/job-posts/[jobPostId]` as never,
        params: { jobPostId, workerRole: role },
      } as never);
    } catch (error) {
      console.error("Failed to open job post:", error);
      Alert.alert("Unable to open job", "Please try again.");
    }
  };

  const filteredJobs = nearbyJobs.filter((job) => job.distanceKm <= distanceFilter);
  const nearbyJobGroups = groupJobsByLocation(filteredJobs);
  const selectedJobGroup = nearbyJobGroups.find((group) =>
    group.jobs.some((job) => job.job_post_id === selectedJobId)
  ) ?? null;

  const changeDistanceFilter = (distance: number) => {
    setDistanceFilter(distance);
    setSelectedJobId(null);
  };

  return (
    <View style={styles.screen}>
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.backButton}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel="Go back"
          onPress={() => router.back()}
        >
          <ArrowLeft size={18} color={TEXT_DARK} />
        </TouchableOpacity>
        <View style={styles.headingBlock}>
          <Text style={styles.title}>Jobs near you</Text>
          <Text style={styles.subtitle}>Matching open jobs near you</Text>
        </View>
      </View>

      <View style={styles.distanceFilter}>
        <Text style={styles.distanceLabel}>Within</Text>
        <View style={styles.distanceOptions}>
          {DISTANCE_OPTIONS.map((distance) => (
            <TouchableOpacity
              key={distance}
              style={[styles.distanceOption, distanceFilter === distance && styles.distanceOptionActive]}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityState={{ selected: distanceFilter === distance }}
              accessibilityLabel={`Show jobs within ${distance} kilometers`}
              onPress={() => changeDistanceFilter(distance)}
            >
              <Text style={[styles.distanceOptionText, distanceFilter === distance && styles.distanceOptionTextActive]}>
                {distance} km
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {isLoading ? (
        <View style={styles.state}>
          <ActivityIndicator color={ORANGE} size="large" />
          <Text style={styles.stateText}>Finding nearby jobs...</Text>
        </View>
      ) : nearbyLocation ? (
        <>
          <MapView
            ref={mapRef}
            style={styles.map}
            mapType="standard"
            initialRegion={regionForDistance(nearbyLocation, distanceFilter)}
            onMapReady={() => setIsMapReady(true)}
            showsUserLocation
            showsMyLocationButton
          >
            <Circle
              center={nearbyLocation}
              radius={distanceFilter * 1000}
              strokeColor="rgba(232, 123, 62, 0.85)"
              strokeWidth={2}
              fillColor="rgba(232, 123, 62, 0.12)"
            />
            {selectedJobGroup && (
              <Circle
                center={{ latitude: selectedJobGroup.latitude, longitude: selectedJobGroup.longitude }}
                radius={120}
                strokeColor="rgba(232, 123, 62, 0.95)"
                strokeWidth={3}
                fillColor="rgba(232, 123, 62, 0.14)"
              />
            )}
            {nearbyJobGroups.map((group) => {
              const isSelected = group.jobs.some((job) => job.job_post_id === selectedJobId);
              return (
                <Marker
                  key={`${group.key}-${isSelected ? "selected" : "default"}`}
                  coordinate={{ latitude: group.latitude, longitude: group.longitude }}
                  pinColor={isSelected ? ORANGE : NAVY}
                  onPress={() => setSelectedJobId(group.jobs[0].job_post_id)}
                />
              );
            })}
          </MapView>
          {filteredJobs.length > 0 ? (
            <View style={styles.jobResults}>
              <Text style={styles.jobResultsTitle}>
                {filteredJobs.length} {filteredJobs.length === 1 ? "job" : "jobs"} within {distanceFilter} km
              </Text>
              <ScrollView
                style={styles.jobResultsList}
                contentContainerStyle={styles.jobResultsContent}
                showsVerticalScrollIndicator={false}
              >
                {filteredJobs.map((job) => (
                  <TouchableOpacity
                    key={job.job_post_id}
                    style={styles.jobResultCard}
                    activeOpacity={0.85}
                    onPress={() => openJobPost(job.job_post_id)}
                  >
                    <View style={styles.jobResultInfo}>
                      <Text style={styles.jobResultTitle} numberOfLines={1}>
                        {job.job_title || "Untitled job"}
                      </Text>
                      <Text style={styles.jobResultMeta} numberOfLines={1}>
                        {job.distanceKm.toFixed(1)} km away · {formatBudget(job.budget)}
                      </Text>
                    </View>
                    <Text style={styles.jobAction}>View</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
          ) : (
            <View style={styles.notice}>
              <MapPin size={16} color={TEXT_MUTED} />
              <Text style={styles.noticeText}>
                {errorMessage || mapNotice || `No matching jobs within ${distanceFilter} km.`}
              </Text>
              <TouchableOpacity
                onPress={() => void loadNearbyJobs()}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel="Refresh nearby jobs"
              >
                <Text style={styles.jobAction}>Refresh</Text>
              </TouchableOpacity>
            </View>
          )}
        </>
      ) : (
        <View style={styles.state}>
          <MapPin size={28} color={ORANGE} />
          <Text style={styles.stateText}>{errorMessage || "Location is unavailable."}</Text>
          <TouchableOpacity
            style={styles.retryButton}
            onPress={permissionBlocked ? () => void Linking.openSettings() : loadNearbyJobs}
          >
            <Text style={styles.retryText}>{permissionBlocked ? "Open Settings" : "Try again"}</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

function createStyles() {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: "#FFFFFF" },
    header: { minHeight: 76, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 20, paddingVertical: 12 },
    backButton: { width: 40, height: 40, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: BORDER, borderRadius: 20, backgroundColor: "#FFFFFF", marginRight: 6 },
    headingBlock: { flex: 1, gap: 3 },
    title: { color: TEXT_DARK, fontSize: 20, lineHeight: 26, fontWeight: "800" },
    subtitle: { color: TEXT_MUTED, fontSize: 13, lineHeight: 18 },
    map: { flex: 1, width: "100%", minHeight: 280 },
    state: { flex: 1, minHeight: 280, alignItems: "center", justifyContent: "center", gap: 12, paddingHorizontal: 28 },
    stateText: { color: TEXT_MUTED, fontSize: 14, lineHeight: 20, textAlign: "center" },
    retryButton: { marginTop: 4, paddingHorizontal: 18, paddingVertical: 11, borderRadius: 8, backgroundColor: NAVY },
    retryText: { color: "#FFFFFF", fontSize: 13, fontWeight: "700" },
    distanceFilter: { minHeight: 52, flexDirection: "row", alignItems: "center", justifyContent: "flex-start", gap: 18, paddingHorizontal: 20, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: BORDER, backgroundColor: "#FFFFFF" },
    distanceLabel: { color: NAVY, fontSize: 12, fontWeight: "700" },
    distanceOptions: { flexDirection: "row", alignItems: "center", gap: 6 },
    distanceOption: { minWidth: 48, height: 32, alignItems: "center", justifyContent: "center", paddingHorizontal: 8, borderWidth: 1, borderColor: BORDER, borderRadius: 16, backgroundColor: "#FFFFFF" },
    distanceOptionActive: { borderColor: NAVY, backgroundColor: NAVY },
    distanceOptionText: { color: TEXT_MUTED, fontSize: 11, fontWeight: "600" },
    distanceOptionTextActive: { color: "#FFFFFF" },
    notice: { minHeight: 62, flexDirection: "row", alignItems: "center", gap: 9, paddingHorizontal: 20, paddingVertical: 14, borderTopWidth: 1, borderTopColor: "rgba(255,255,255,0.12)", backgroundColor: NAVY },
    noticeText: { flex: 1, color: "#E0E5EE", fontSize: 13, lineHeight: 18 },
    jobAction: { color: ORANGE, fontSize: 13, fontWeight: "700" },
    jobResults: { maxHeight: 240, gap: 8, paddingHorizontal: 14, paddingVertical: 10, borderTopWidth: 1, borderTopColor: "rgba(255,255,255,0.12)", backgroundColor: NAVY },
    jobResultsTitle: { color: "#FFFFFF", fontSize: 12, fontWeight: "700" },
    jobResultsList: { maxHeight: 195 },
    jobResultsContent: { gap: 6 },
    jobResultCard: { width: "100%", minHeight: 58, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 11, paddingVertical: 9, borderWidth: 1, borderColor: "rgba(255,255,255,0.12)", borderRadius: 8, backgroundColor: "#34394D" },
    jobResultInfo: { flex: 1, gap: 4 },
    jobResultTitle: { color: "#FFFFFF", fontSize: 13, fontWeight: "700" },
    jobResultMeta: { color: "#D7DBE6", fontSize: 11 },
  });
}
