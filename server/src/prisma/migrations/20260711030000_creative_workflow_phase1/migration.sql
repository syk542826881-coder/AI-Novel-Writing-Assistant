-- Phase 1 Creative Workflow runtime + versioned artifacts + drama continuity tables
-- PostgreSQL dialect (TIMESTAMP(3) / BOOLEAN / DOUBLE PRECISION). Not a SQLite copy.

CREATE TABLE "CreativeWorkflowTask" (
    "id" TEXT NOT NULL,
    "projectType" TEXT NOT NULL DEFAULT 'drama',
    "projectId" TEXT NOT NULL,
    "workflowId" TEXT NOT NULL DEFAULT 'drama.v1.vertical_slice',
    "title" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "progress" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "currentStage" TEXT,
    "currentItemKey" TEXT,
    "currentItemLabel" TEXT,
    "checkpointType" TEXT,
    "checkpointSummary" TEXT,
    "resumeTargetJson" TEXT,
    "seedPayloadJson" TEXT,
    "pendingManualRecovery" BOOLEAN NOT NULL DEFAULT false,
    "heartbeatAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "cancelRequestedAt" TIMESTAMP(3),
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 3,
    "lastError" TEXT,
    "promptTokens" INTEGER NOT NULL DEFAULT 0,
    "completionTokens" INTEGER NOT NULL DEFAULT 0,
    "totalTokens" INTEGER NOT NULL DEFAULT 0,
    "llmCallCount" INTEGER NOT NULL DEFAULT 0,
    "lastTokenRecordedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CreativeWorkflowTask_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CreativeRun" (
    "id" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "projectType" TEXT NOT NULL DEFAULT 'drama',
    "projectId" TEXT NOT NULL,
    "runKey" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "policyJson" TEXT,
    "currentStepKey" TEXT,
    "resumeCursorJson" TEXT,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CreativeRun_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CreativeStepRun" (
    "id" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "projectType" TEXT NOT NULL DEFAULT 'drama',
    "projectId" TEXT NOT NULL,
    "stepKey" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "idempotencyKey" TEXT NOT NULL,
    "attempt" INTEGER NOT NULL DEFAULT 0,
    "inputJson" TEXT,
    "outputJson" TEXT,
    "readArtifactIdsJson" TEXT,
    "writeArtifactIdsJson" TEXT,
    "promptAssetKey" TEXT,
    "promptVersion" TEXT,
    "modelRoute" TEXT,
    "confirmationStatus" TEXT NOT NULL DEFAULT 'not_required',
    "recoveryInfoJson" TEXT,
    "tokenPrompt" INTEGER NOT NULL DEFAULT 0,
    "tokenCompletion" INTEGER NOT NULL DEFAULT 0,
    "tokenTotal" INTEGER NOT NULL DEFAULT 0,
    "durationMs" INTEGER,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CreativeStepRun_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CreativeCheckpoint" (
    "id" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "runId" TEXT,
    "stepRunId" TEXT,
    "version" INTEGER NOT NULL,
    "stepKey" TEXT NOT NULL,
    "stateJson" TEXT NOT NULL,
    "summary" TEXT,
    "resumeTargetJson" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CreativeCheckpoint_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CreativeEvent" (
    "id" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "runId" TEXT,
    "stepRunId" TEXT,
    "type" TEXT NOT NULL,
    "severity" TEXT NOT NULL DEFAULT 'info',
    "summary" TEXT NOT NULL,
    "metadataJson" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CreativeEvent_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CreativeArtifact" (
    "id" TEXT NOT NULL,
    "projectType" TEXT NOT NULL DEFAULT 'drama',
    "projectId" TEXT NOT NULL,
    "artifactType" TEXT NOT NULL,
    "stableKey" TEXT NOT NULL,
    "scopeType" TEXT,
    "scopeId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'candidate',
    "lockedByUser" BOOLEAN NOT NULL DEFAULT false,
    "currentAcceptedVersionId" TEXT,
    "title" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CreativeArtifact_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CreativeArtifactVersion" (
    "id" TEXT NOT NULL,
    "artifactId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'candidate',
    "source" TEXT NOT NULL DEFAULT 'ai',
    "contentJson" TEXT NOT NULL,
    "contentText" TEXT,
    "contentHash" TEXT NOT NULL,
    "schemaVersion" TEXT NOT NULL DEFAULT 'v1',
    "promptAssetKey" TEXT,
    "promptVersion" TEXT,
    "modelRoute" TEXT,
    "sourceStepRunId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CreativeArtifactVersion_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CreativeDependency" (
    "id" TEXT NOT NULL,
    "fromVersionId" TEXT NOT NULL,
    "toVersionId" TEXT NOT NULL,
    "dependencyType" TEXT NOT NULL DEFAULT 'hard',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CreativeDependency_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CreativeWorkflowDecision" (
    "id" TEXT NOT NULL,
    "taskId" TEXT,
    "projectType" TEXT NOT NULL DEFAULT 'drama',
    "projectId" TEXT NOT NULL,
    "decisionType" TEXT NOT NULL,
    "artifactId" TEXT,
    "artifactVersionId" TEXT,
    "actor" TEXT NOT NULL DEFAULT 'user',
    "rationale" TEXT,
    "payloadJson" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CreativeWorkflowDecision_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CreativeViewState" (
    "id" TEXT NOT NULL,
    "projectType" TEXT NOT NULL DEFAULT 'drama',
    "projectId" TEXT NOT NULL,
    "viewType" TEXT NOT NULL,
    "layoutJson" TEXT NOT NULL DEFAULT '{}',
    "collapsedGroupsJson" TEXT NOT NULL DEFAULT '[]',
    "filtersJson" TEXT NOT NULL DEFAULT '{}',
    "focusNodeId" TEXT,
    "episodeSnapshot" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CreativeViewState_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DramaRelationship" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "fromCharacterKey" TEXT NOT NULL,
    "toCharacterKey" TEXT NOT NULL,
    "surfaceRelation" TEXT,
    "hiddenRelation" TEXT,
    "powerBalance" DOUBLE PRECISION,
    "trustLevel" DOUBLE PRECISION,
    "knowledgeAsymmetry" TEXT,
    "currentPhase" TEXT,
    "tensionSource" TEXT,
    "secret" TEXT,
    "validFromEpisode" INTEGER NOT NULL DEFAULT 1,
    "validToEpisode" INTEGER,
    "sourceArtifactVersionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "DramaRelationship_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DramaPromise" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "promiseKey" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "setupText" TEXT NOT NULL,
    "expectedPayoff" TEXT,
    "dueWindowStart" INTEGER,
    "dueWindowEnd" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'planned',
    "setupEpisode" INTEGER,
    "payoffEpisode" INTEGER,
    "sourceArtifactVersionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "DramaPromise_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DramaStateEntry" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "subjectType" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "valueJson" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'proposed',
    "validFromEpisode" INTEGER NOT NULL DEFAULT 1,
    "sourceArtifactVersionId" TEXT,
    "decisionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "DramaStateEntry_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DramaScene" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "episodeOrder" INTEGER NOT NULL,
    "order" INTEGER NOT NULL,
    "location" TEXT,
    "timeOfDay" TEXT,
    "characterRefsJson" TEXT,
    "objective" TEXT,
    "obstacle" TEXT,
    "visibleAction" TEXT,
    "turn" TEXT,
    "outState" TEXT,
    "currentDraftArtifactId" TEXT,
    "sourceArtifactVersionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "DramaScene_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CreativeWorkflowTask_projectType_projectId_updatedAt_idx" ON "CreativeWorkflowTask"("projectType", "projectId", "updatedAt");
CREATE INDEX "CreativeWorkflowTask_status_updatedAt_idx" ON "CreativeWorkflowTask"("status", "updatedAt");
CREATE INDEX "CreativeWorkflowTask_workflowId_updatedAt_idx" ON "CreativeWorkflowTask"("workflowId", "updatedAt");

CREATE UNIQUE INDEX "CreativeRun_taskId_runKey_key" ON "CreativeRun"("taskId", "runKey");
CREATE INDEX "CreativeRun_projectType_projectId_updatedAt_idx" ON "CreativeRun"("projectType", "projectId", "updatedAt");
CREATE INDEX "CreativeRun_status_updatedAt_idx" ON "CreativeRun"("status", "updatedAt");

CREATE UNIQUE INDEX "CreativeStepRun_idempotencyKey_key" ON "CreativeStepRun"("idempotencyKey");
CREATE INDEX "CreativeStepRun_runId_stepKey_idx" ON "CreativeStepRun"("runId", "stepKey");
CREATE INDEX "CreativeStepRun_taskId_status_updatedAt_idx" ON "CreativeStepRun"("taskId", "status", "updatedAt");
CREATE INDEX "CreativeStepRun_projectType_projectId_stepKey_idx" ON "CreativeStepRun"("projectType", "projectId", "stepKey");

CREATE UNIQUE INDEX "CreativeCheckpoint_taskId_version_key" ON "CreativeCheckpoint"("taskId", "version");
CREATE INDEX "CreativeCheckpoint_taskId_createdAt_idx" ON "CreativeCheckpoint"("taskId", "createdAt");
CREATE INDEX "CreativeCheckpoint_runId_createdAt_idx" ON "CreativeCheckpoint"("runId", "createdAt");

CREATE INDEX "CreativeEvent_taskId_occurredAt_idx" ON "CreativeEvent"("taskId", "occurredAt");
CREATE INDEX "CreativeEvent_runId_occurredAt_idx" ON "CreativeEvent"("runId", "occurredAt");
CREATE INDEX "CreativeEvent_type_occurredAt_idx" ON "CreativeEvent"("type", "occurredAt");

CREATE UNIQUE INDEX "CreativeArtifact_projectType_projectId_stableKey_key" ON "CreativeArtifact"("projectType", "projectId", "stableKey");
CREATE INDEX "CreativeArtifact_projectType_projectId_artifactType_idx" ON "CreativeArtifact"("projectType", "projectId", "artifactType");
CREATE INDEX "CreativeArtifact_status_updatedAt_idx" ON "CreativeArtifact"("status", "updatedAt");

CREATE UNIQUE INDEX "CreativeArtifactVersion_artifactId_version_key" ON "CreativeArtifactVersion"("artifactId", "version");
CREATE INDEX "CreativeArtifactVersion_status_updatedAt_idx" ON "CreativeArtifactVersion"("status", "updatedAt");
CREATE INDEX "CreativeArtifactVersion_contentHash_idx" ON "CreativeArtifactVersion"("contentHash");
CREATE INDEX "CreativeArtifactVersion_sourceStepRunId_idx" ON "CreativeArtifactVersion"("sourceStepRunId");

CREATE UNIQUE INDEX "CreativeDependency_fromVersionId_toVersionId_key" ON "CreativeDependency"("fromVersionId", "toVersionId");
CREATE INDEX "CreativeDependency_toVersionId_idx" ON "CreativeDependency"("toVersionId");

CREATE INDEX "CreativeWorkflowDecision_projectType_projectId_createdAt_idx" ON "CreativeWorkflowDecision"("projectType", "projectId", "createdAt");
CREATE INDEX "CreativeWorkflowDecision_decisionType_createdAt_idx" ON "CreativeWorkflowDecision"("decisionType", "createdAt");
CREATE INDEX "CreativeWorkflowDecision_artifactVersionId_idx" ON "CreativeWorkflowDecision"("artifactVersionId");

CREATE UNIQUE INDEX "CreativeViewState_projectType_projectId_viewType_key" ON "CreativeViewState"("projectType", "projectId", "viewType");
CREATE INDEX "CreativeViewState_projectType_projectId_idx" ON "CreativeViewState"("projectType", "projectId");

CREATE INDEX "DramaRelationship_projectId_validFromEpisode_idx" ON "DramaRelationship"("projectId", "validFromEpisode");
CREATE INDEX "DramaRelationship_fromCharacterKey_toCharacterKey_idx" ON "DramaRelationship"("fromCharacterKey", "toCharacterKey");
CREATE INDEX "DramaRelationship_sourceArtifactVersionId_idx" ON "DramaRelationship"("sourceArtifactVersionId");

CREATE UNIQUE INDEX "DramaPromise_projectId_promiseKey_key" ON "DramaPromise"("projectId", "promiseKey");
CREATE INDEX "DramaPromise_projectId_status_idx" ON "DramaPromise"("projectId", "status");
CREATE INDEX "DramaPromise_sourceArtifactVersionId_idx" ON "DramaPromise"("sourceArtifactVersionId");

CREATE UNIQUE INDEX "DramaStateEntry_projectId_category_subjectType_subjectId_key_validFromEpisode_status_key" ON "DramaStateEntry"("projectId", "category", "subjectType", "subjectId", "key", "validFromEpisode", "status");
CREATE INDEX "DramaStateEntry_projectId_status_validFromEpisode_idx" ON "DramaStateEntry"("projectId", "status", "validFromEpisode");
CREATE INDEX "DramaStateEntry_projectId_category_subjectId_idx" ON "DramaStateEntry"("projectId", "category", "subjectId");
CREATE INDEX "DramaStateEntry_sourceArtifactVersionId_idx" ON "DramaStateEntry"("sourceArtifactVersionId");

CREATE UNIQUE INDEX "DramaScene_projectId_episodeOrder_order_key" ON "DramaScene"("projectId", "episodeOrder", "order");
CREATE INDEX "DramaScene_projectId_episodeOrder_idx" ON "DramaScene"("projectId", "episodeOrder");
CREATE INDEX "DramaScene_sourceArtifactVersionId_idx" ON "DramaScene"("sourceArtifactVersionId");

ALTER TABLE "CreativeRun" ADD CONSTRAINT "CreativeRun_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "CreativeWorkflowTask"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "CreativeStepRun" ADD CONSTRAINT "CreativeStepRun_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "CreativeWorkflowTask"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CreativeStepRun" ADD CONSTRAINT "CreativeStepRun_runId_fkey" FOREIGN KEY ("runId") REFERENCES "CreativeRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "CreativeCheckpoint" ADD CONSTRAINT "CreativeCheckpoint_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "CreativeWorkflowTask"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CreativeCheckpoint" ADD CONSTRAINT "CreativeCheckpoint_runId_fkey" FOREIGN KEY ("runId") REFERENCES "CreativeRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CreativeCheckpoint" ADD CONSTRAINT "CreativeCheckpoint_stepRunId_fkey" FOREIGN KEY ("stepRunId") REFERENCES "CreativeStepRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "CreativeEvent" ADD CONSTRAINT "CreativeEvent_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "CreativeWorkflowTask"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CreativeEvent" ADD CONSTRAINT "CreativeEvent_runId_fkey" FOREIGN KEY ("runId") REFERENCES "CreativeRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CreativeEvent" ADD CONSTRAINT "CreativeEvent_stepRunId_fkey" FOREIGN KEY ("stepRunId") REFERENCES "CreativeStepRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "CreativeArtifactVersion" ADD CONSTRAINT "CreativeArtifactVersion_artifactId_fkey" FOREIGN KEY ("artifactId") REFERENCES "CreativeArtifact"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CreativeArtifactVersion" ADD CONSTRAINT "CreativeArtifactVersion_sourceStepRunId_fkey" FOREIGN KEY ("sourceStepRunId") REFERENCES "CreativeStepRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "CreativeDependency" ADD CONSTRAINT "CreativeDependency_fromVersionId_fkey" FOREIGN KEY ("fromVersionId") REFERENCES "CreativeArtifactVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CreativeDependency" ADD CONSTRAINT "CreativeDependency_toVersionId_fkey" FOREIGN KEY ("toVersionId") REFERENCES "CreativeArtifactVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "CreativeWorkflowDecision" ADD CONSTRAINT "CreativeWorkflowDecision_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "CreativeWorkflowTask"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CreativeWorkflowDecision" ADD CONSTRAINT "CreativeWorkflowDecision_artifactId_fkey" FOREIGN KEY ("artifactId") REFERENCES "CreativeArtifact"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CreativeWorkflowDecision" ADD CONSTRAINT "CreativeWorkflowDecision_artifactVersionId_fkey" FOREIGN KEY ("artifactVersionId") REFERENCES "CreativeArtifactVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "DramaRelationship" ADD CONSTRAINT "DramaRelationship_sourceArtifactVersionId_fkey" FOREIGN KEY ("sourceArtifactVersionId") REFERENCES "CreativeArtifactVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "DramaPromise" ADD CONSTRAINT "DramaPromise_sourceArtifactVersionId_fkey" FOREIGN KEY ("sourceArtifactVersionId") REFERENCES "CreativeArtifactVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "DramaStateEntry" ADD CONSTRAINT "DramaStateEntry_sourceArtifactVersionId_fkey" FOREIGN KEY ("sourceArtifactVersionId") REFERENCES "CreativeArtifactVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "DramaScene" ADD CONSTRAINT "DramaScene_sourceArtifactVersionId_fkey" FOREIGN KEY ("sourceArtifactVersionId") REFERENCES "CreativeArtifactVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;
