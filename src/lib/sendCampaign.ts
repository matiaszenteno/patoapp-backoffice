import { getFreshAccessToken } from "./auth";
import { type CampaignSendResponse, describeCampaignSendResult } from "./notificationCampaigns";
import { supabase } from "./supabase";

/** Pide a send-campaign que envíe una campaña aprobada (o una prueba) y resume el resultado. */
export async function sendCampaign(campaignId: string) {
  const token = await getFreshAccessToken();
  if (!token) throw new Error("no autenticado.");
  const { data, error } = await supabase.functions.invoke("send-campaign", {
    body: { campaign_id: campaignId },
    headers: { Authorization: `Bearer ${token}` },
  });
  if (error) throw new Error(error.message);
  return describeCampaignSendResult(campaignId, data as CampaignSendResponse | null);
}
