import "server-only";
import {
  DefaultAzureCredential,
  getBearerTokenProvider,
} from "@azure/identity";
import OpenAI from "openai";
import { env } from "@/lib/env";

export class AiNotConfiguredError extends Error {
  constructor() {
    super("AZURE_OPENAI_ENDPOINT is not set");
    this.name = "AiNotConfiguredError";
  }
}

const globalForAi = globalThis as unknown as { emailButlerAi?: OpenAI };

/**
 * OpenAI client for the Azure OpenAI v1 endpoint. Uses Entra ID tokens from
 * DefaultAzureCredential: Azure CLI login locally, managed identity when deployed.
 * The identity needs the "Cognitive Services OpenAI User" role on the resource.
 */
export function aiClient(): OpenAI {
  if (!globalForAi.emailButlerAi) {
    const endpoint = env().AZURE_OPENAI_ENDPOINT;
    if (!endpoint) throw new AiNotConfiguredError();
    globalForAi.emailButlerAi = new OpenAI({
      baseURL: new URL("openai/v1/", endpoint).toString(),
      apiKey: getBearerTokenProvider(
        new DefaultAzureCredential(),
        "https://cognitiveservices.azure.com/.default",
      ),
    });
  }
  return globalForAi.emailButlerAi;
}
