import { apiClient } from "../api/apiClient";
import { getProfile } from "./profile.service";

export const getBatchDetails = async () => {
    try {
        const batchId = (await getProfile()).batchId
        const batchDetails = apiClient.get(`/batch/get-by-id/${batchId}`);
        return batchDetails
    } catch (error) {
        // 
    }
}