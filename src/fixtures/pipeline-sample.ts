// Fictional pipeline cards for demo mode only (no database connected: showsSamples()).
// Never shown next to real data. Every business is made up ("(sample)"); towns are real
// places in the agency's area so the board looks realistic.

import type { BoardCard } from "@/lib/pipeline";
import { dealMonthlyUsd, type OfferId } from "@/lib/offers";

export const SAMPLE_REPS: Record<string, string> = { "sample-rep-1": "Rep A (sample)", "sample-rep-2": "Rep B (sample)" };

function c(id: string, name: string, town: string, county: string, status: BoardCard["status"], offers: OfferId[], assignedTo: string | null, nextFollowUp: string | null, score: number, wonConfirmed = false): BoardCard {
  return { id, name, town, county, status, offers, monthlyUsd: dealMonthlyUsd(offers), assignedTo, nextFollowUp, score, wonConfirmed };
}

export const samplePipeline: BoardCard[] = [
  c("s1", "Sample Roofing Co. (sample)", "Austintown", "Mahoning", "new", ["seo"], null, null, 82),
  c("s2", "Sample Concrete (sample)", "Boardman", "Mahoning", "new", ["website", "seo"], null, null, 74),
  c("s3", "Sample HVAC (sample)", "Niles", "Trumbull", "new", ["ads"], "sample-rep-1", null, 77),
  c("s4", "Sample Plumbing (sample)", "Canfield", "Mahoning", "visited", ["seo"], "sample-rep-1", "2026-11-27", 69),
  c("s5", "Sample Landscaping (sample)", "Warren", "Trumbull", "talked", ["website"], "sample-rep-2", "2026-11-26", 61),
  c("s6", "Sample Remodeling (sample)", "Salem", "Columbiana", "interested", ["seo", "ads"], "sample-rep-1", "2026-11-28", 88),
  c("s7", "Sample Electric (sample)", "Poland", "Mahoning", "audit", ["seo"], "sample-rep-2", "2026-11-29", 72),
  c("s8", "Sample Paving (sample)", "East Liverpool", "Columbiana", "proposal", ["website", "seo"], "sample-rep-1", "2026-12-01", 66),
  c("s9", "Sample Tree Service (sample)", "Girard", "Trumbull", "won", ["seo"], "sample-rep-2", null, 70, true),
  c("s10", "Sample Garage Doors (sample)", "Hubbard", "Trumbull", "lost", ["ads"], "sample-rep-1", null, 58),
];
