import { EmbeddingService } from "./EmbeddingService";
import { VectorStoreService } from "./VectorStoreService";
import { HybridRetrievalService } from "./HybridRetrievalService";
import { RagIndexService } from "./RagIndexService";
import { RagContextualChunkService } from "./RagContextualChunkService";
import { RagRerankerService } from "./RagRerankerService";
import { RagJobCleanupService } from "./RagJobCleanupService";
import { RagRetrievalTraceRetention } from "./RagRetrievalTraceRetention";
import { RagWorker } from "./RagWorker";

/**
 * Lazy ragServices container.
 *
 * Phase 0 note: eager `new RagContextualChunkService()` at module load time
 * re-enters this barrel through promptRunner → coreCharacter.prompts → rag/index
 * while the class export is still incomplete (CJS partial export). Deferred
 * construction keeps the public surface identical but breaks the cycle.
 */
type RagServices = {
  embeddingService: EmbeddingService;
  vectorStoreService: VectorStoreService;
  ragContextualChunkService: RagContextualChunkService;
  ragRerankerService: RagRerankerService;
  ragIndexService: RagIndexService;
  ragJobCleanupService: RagJobCleanupService;
  ragRetrievalTraceRetention: RagRetrievalTraceRetention;
  hybridRetrievalService: HybridRetrievalService;
  ragWorker: RagWorker;
};

let cached: RagServices | null = null;

function getServices(): RagServices {
  if (cached) {
    return cached;
  }

  const embeddingService = new EmbeddingService();
  const vectorStoreService = new VectorStoreService();
  const ragContextualChunkService = new RagContextualChunkService();
  const ragRerankerService = new RagRerankerService();
  const ragIndexService = new RagIndexService(
    embeddingService,
    vectorStoreService,
    ragContextualChunkService,
  );
  const ragJobCleanupService = new RagJobCleanupService();
  const ragRetrievalTraceRetention = new RagRetrievalTraceRetention();
  const hybridRetrievalService = new HybridRetrievalService(
    embeddingService,
    vectorStoreService,
    ragRerankerService,
  );
  const ragWorker = new RagWorker(ragIndexService);

  cached = {
    embeddingService,
    vectorStoreService,
    ragContextualChunkService,
    ragRerankerService,
    ragIndexService,
    ragJobCleanupService,
    ragRetrievalTraceRetention,
    hybridRetrievalService,
    ragWorker,
  };
  return cached;
}

export const ragServices: RagServices = {
  get embeddingService() {
    return getServices().embeddingService;
  },
  get vectorStoreService() {
    return getServices().vectorStoreService;
  },
  get ragContextualChunkService() {
    return getServices().ragContextualChunkService;
  },
  get ragRerankerService() {
    return getServices().ragRerankerService;
  },
  get ragIndexService() {
    return getServices().ragIndexService;
  },
  get ragJobCleanupService() {
    return getServices().ragJobCleanupService;
  },
  get ragRetrievalTraceRetention() {
    return getServices().ragRetrievalTraceRetention;
  },
  get hybridRetrievalService() {
    return getServices().hybridRetrievalService;
  },
  get ragWorker() {
    return getServices().ragWorker;
  },
};
