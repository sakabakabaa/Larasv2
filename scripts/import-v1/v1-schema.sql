-- LARAS v1 (PocketBase) SQLite schema, schema only (no data). Used to build synthetic fixtures for tests.
-- sqlite_stat1/sqlite_stat4 CREATE statements were removed (reserved internal names).
CREATE TABLE `_migrations` (file VARCHAR(255) PRIMARY KEY NOT NULL, applied INTEGER NOT NULL);
CREATE TABLE `_params` (
			`id`      TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL,
			`value`   JSON DEFAULT NULL,
			`created` TEXT DEFAULT (strftime('%Y-%m-%d %H:%M:%fZ')) NOT NULL,
			`updated` TEXT DEFAULT (strftime('%Y-%m-%d %H:%M:%fZ')) NOT NULL
		);
CREATE TABLE `_collections` (
				`id`         TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL,
				`system`     BOOLEAN DEFAULT FALSE NOT NULL,
				`type`       TEXT DEFAULT "base" NOT NULL,
				`name`       TEXT UNIQUE NOT NULL,
				`fields`     JSON DEFAULT "[]" NOT NULL,
				`indexes`    JSON DEFAULT "[]" NOT NULL,
				`listRule`   TEXT DEFAULT NULL,
				`viewRule`   TEXT DEFAULT NULL,
				`createRule` TEXT DEFAULT NULL,
				`updateRule` TEXT DEFAULT NULL,
				`deleteRule` TEXT DEFAULT NULL,
				`options`    JSON DEFAULT "{}" NOT NULL,
				`created`    TEXT DEFAULT (strftime('%Y-%m-%d %H:%M:%fZ')) NOT NULL,
				`updated`    TEXT DEFAULT (strftime('%Y-%m-%d %H:%M:%fZ')) NOT NULL
			);
CREATE TABLE `_mfas` (`collectionRef` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `method` TEXT DEFAULT '' NOT NULL, `recordRef` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL);
CREATE TABLE `_otps` (`collectionRef` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `password` TEXT DEFAULT '' NOT NULL, `recordRef` TEXT DEFAULT '' NOT NULL, `sentTo` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL);
CREATE TABLE `_externalAuths` (`collectionRef` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `provider` TEXT DEFAULT '' NOT NULL, `providerId` TEXT DEFAULT '' NOT NULL, `recordRef` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL);
CREATE TABLE `_authOrigins` (`collectionRef` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `fingerprint` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `recordRef` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL);
CREATE TABLE `_superusers` (`created` TEXT DEFAULT '' NOT NULL, `email` TEXT DEFAULT '' NOT NULL, `emailVisibility` BOOLEAN DEFAULT FALSE NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `password` TEXT DEFAULT '' NOT NULL, `tokenKey` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL, `verified` BOOLEAN DEFAULT FALSE NOT NULL);
CREATE TABLE `users` (`avatar` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `email` TEXT DEFAULT '' NOT NULL, `emailVisibility` BOOLEAN DEFAULT FALSE NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `name` TEXT DEFAULT '' NOT NULL, `password` TEXT DEFAULT '' NOT NULL, `tokenKey` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL, `verified` BOOLEAN DEFAULT FALSE NOT NULL, "role" TEXT DEFAULT '' NOT NULL, "nim" TEXT DEFAULT '' NOT NULL, "mustChangePassword" BOOLEAN DEFAULT FALSE NOT NULL, "recoveryEmail" TEXT DEFAULT '' NOT NULL, "recoveryEmailVerified" BOOLEAN DEFAULT FALSE NOT NULL, "language" TEXT DEFAULT '' NOT NULL);
CREATE TABLE `_integratedAiMessages` (`content` JSON DEFAULT NULL, `created` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `role` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL, `userId` TEXT DEFAULT '' NOT NULL);
CREATE TABLE `_integratedAiImages` (`created` TEXT DEFAULT '' NOT NULL, `file` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL);
CREATE TABLE `courses` (`academicYear` TEXT DEFAULT '' NOT NULL, `code` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `description` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `owner` TEXT DEFAULT '' NOT NULL, `rps` TEXT DEFAULT '' NOT NULL, `semester` TEXT DEFAULT '' NOT NULL, `syllabus` TEXT DEFAULT '' NOT NULL, `title` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL, "rpsFile" TEXT DEFAULT '' NOT NULL, "credits" NUMERIC DEFAULT 0 NOT NULL, "prerequisites" TEXT DEFAULT '' NOT NULL, "courseGroup" TEXT DEFAULT '' NOT NULL, "lecturerName" TEXT DEFAULT '' NOT NULL, "publishedAt" TEXT DEFAULT '' NOT NULL, "workloadLecture" NUMERIC DEFAULT 0 NOT NULL, "workloadTutorial" NUMERIC DEFAULT 0 NOT NULL, "workloadPractice" NUMERIC DEFAULT 0 NOT NULL, "workloadIndependent" NUMERIC DEFAULT 0 NOT NULL, "workloadTotal" NUMERIC DEFAULT 0 NOT NULL, "strategies" TEXT DEFAULT '' NOT NULL, "workloadNotes" TEXT DEFAULT '' NOT NULL, "assessmentNotes" TEXT DEFAULT '' NOT NULL, "thumbnail" TEXT DEFAULT '' NOT NULL, "reviewerName" TEXT DEFAULT '' NOT NULL, "approverName" TEXT DEFAULT '' NOT NULL, "demonstrableOutcomes" TEXT DEFAULT '' NOT NULL, "learningSteps" TEXT DEFAULT '' NOT NULL, "workloadBreakdown" JSON DEFAULT NULL, "workloadIdealHours" NUMERIC DEFAULT 0 NOT NULL, "workloadSksMatch" TEXT DEFAULT '' NOT NULL);
CREATE TABLE `class_sessions` (`completed` BOOLEAN DEFAULT FALSE NOT NULL, `course` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `date` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `notes` TEXT DEFAULT '' NOT NULL, `owner` TEXT DEFAULT '' NOT NULL, `title` TEXT DEFAULT '' NOT NULL, `topic` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL, `week` NUMERIC DEFAULT 0 NOT NULL, `cpls` JSON DEFAULT '[]' NOT NULL, `cpmks` JSON DEFAULT '[]' NOT NULL, `subCpmks` JSON DEFAULT '[]' NOT NULL, `topics` JSON DEFAULT '[]' NOT NULL, `assessments` JSON DEFAULT '[]' NOT NULL, "specialWeekType" TEXT DEFAULT '' NOT NULL, "learningIndicator" TEXT DEFAULT '' NOT NULL, "learningMaterial" TEXT DEFAULT '' NOT NULL, "assessmentMethod" TEXT DEFAULT '' NOT NULL, "assessmentWeight" NUMERIC DEFAULT 0 NOT NULL, "synchronousMethod" TEXT DEFAULT '' NOT NULL, "asynchronousMethod" TEXT DEFAULT '' NOT NULL, "duration" TEXT DEFAULT '' NOT NULL, "references" TEXT DEFAULT '' NOT NULL, "accessDateTime" TEXT DEFAULT '' NOT NULL, "section" TEXT DEFAULT '' NOT NULL, "attendanceClosed" BOOLEAN DEFAULT FALSE NOT NULL);
CREATE TABLE `enrollments` (`course` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `owner` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL, "section" TEXT DEFAULT '' NOT NULL);
CREATE TABLE `cpl` (`code` TEXT DEFAULT '' NOT NULL, `course` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `description` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `order` NUMERIC DEFAULT 0 NOT NULL, `owner` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL);
CREATE TABLE `cpmk` (`code` TEXT DEFAULT '' NOT NULL, `course` TEXT DEFAULT '' NOT NULL, `cpl` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `description` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `order` NUMERIC DEFAULT 0 NOT NULL, `owner` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL, "taxonomy" NUMERIC DEFAULT 0 NOT NULL, "weight" NUMERIC DEFAULT 0 NOT NULL, "criteria" TEXT DEFAULT '' NOT NULL);
CREATE TABLE `sub_cpmk` (`code` TEXT DEFAULT '' NOT NULL, `course` TEXT DEFAULT '' NOT NULL, `cpmk` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `description` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `order` NUMERIC DEFAULT 0 NOT NULL, `owner` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL);
CREATE TABLE `topics` (`code` TEXT DEFAULT '' NOT NULL, `course` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `description` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `order` NUMERIC DEFAULT 0 NOT NULL, `owner` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL);
CREATE TABLE `assessments` (`code` TEXT DEFAULT '' NOT NULL, `course` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `description` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `order` NUMERIC DEFAULT 0 NOT NULL, `owner` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL, `weight` NUMERIC DEFAULT 0 NOT NULL, "componentType" TEXT DEFAULT '' NOT NULL, "bonusMax" NUMERIC DEFAULT 0 NOT NULL);
CREATE TABLE `collaborative_tasks` (`course` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `description` TEXT DEFAULT '' NOT NULL, `groupInfo` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `objectives` TEXT DEFAULT '' NOT NULL, `order` NUMERIC DEFAULT 0 NOT NULL, `owner` TEXT DEFAULT '' NOT NULL, `schedule` TEXT DEFAULT '' NOT NULL, `title` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL, `cpls` JSON DEFAULT '[]' NOT NULL, `cpmks` JSON DEFAULT '[]' NOT NULL, `subCpmks` JSON DEFAULT '[]' NOT NULL, `assessments` JSON DEFAULT '[]' NOT NULL, "method" TEXT DEFAULT '' NOT NULL, "weight" NUMERIC DEFAULT 0 NOT NULL, "subCpmkNote" TEXT DEFAULT '' NOT NULL, "steps" TEXT DEFAULT '' NOT NULL, "outputs" TEXT DEFAULT '' NOT NULL, "indicators" TEXT DEFAULT '' NOT NULL, "notes" TEXT DEFAULT '' NOT NULL);
CREATE TABLE `course_resources` (`course` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `description` TEXT DEFAULT '' NOT NULL, `file` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `kind` TEXT DEFAULT '' NOT NULL, `owner` TEXT DEFAULT '' NOT NULL, `session` TEXT DEFAULT '' NOT NULL, `title` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL, `url` TEXT DEFAULT '' NOT NULL);
CREATE TABLE `assignments` (`course` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `deadline` TEXT DEFAULT '' NOT NULL, `groupInfo` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `instructions` TEXT DEFAULT '' NOT NULL, `mode` TEXT DEFAULT '' NOT NULL, `owner` TEXT DEFAULT '' NOT NULL, `requirements` TEXT DEFAULT '' NOT NULL, `session` TEXT DEFAULT '' NOT NULL, `stages` JSON DEFAULT NULL, `status` TEXT DEFAULT '' NOT NULL, `subCpmk` TEXT DEFAULT '' NOT NULL, `title` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL, "shape" TEXT DEFAULT '' NOT NULL, "taskConfig" JSON DEFAULT NULL, "publicEnabled" BOOLEAN DEFAULT FALSE NOT NULL, "publicToken" TEXT DEFAULT '' NOT NULL, "publicMax" NUMERIC DEFAULT 0 NOT NULL, "checkEnabled" BOOLEAN DEFAULT FALSE NOT NULL, "checkMax" NUMERIC DEFAULT 0 NOT NULL, "activityType" TEXT DEFAULT '' NOT NULL, "allowRevision" BOOLEAN DEFAULT FALSE NOT NULL, "parentAssignment" TEXT DEFAULT '' NOT NULL, "aiAssistEnabled" BOOLEAN DEFAULT FALSE NOT NULL, `attachments` JSON DEFAULT '[]' NOT NULL, "suggestedCriteria" JSON DEFAULT NULL, "feedbackMode" TEXT DEFAULT '' NOT NULL, "personalizationThreshold" NUMERIC DEFAULT 0 NOT NULL, "aiPolicy" JSON DEFAULT NULL, "assessmentGroup" TEXT DEFAULT '' NOT NULL, "assessmentWeight" NUMERIC DEFAULT 0 NOT NULL, "revisionOf" TEXT DEFAULT '' NOT NULL, "revisionWorkflow" JSON DEFAULT NULL);
CREATE TABLE `assignment_submissions` (`assignment` TEXT DEFAULT '' NOT NULL, `content` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `feedback` TEXT DEFAULT '' NOT NULL, `files` JSON DEFAULT '[]' NOT NULL, `grade` NUMERIC DEFAULT 0 NOT NULL, `gradedAt` TEXT DEFAULT '' NOT NULL, `gradedBy` TEXT DEFAULT '' NOT NULL, `group` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `link` TEXT DEFAULT '' NOT NULL, `owner` TEXT DEFAULT '' NOT NULL, `status` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL, "taskAnswers" JSON DEFAULT NULL, "autoScore" NUMERIC DEFAULT 0 NOT NULL, "taskReview" JSON DEFAULT NULL, "transcript" TEXT DEFAULT '' NOT NULL, "transcriptStatus" TEXT DEFAULT '' NOT NULL, "transcriptError" TEXT DEFAULT '' NOT NULL, "transcriptFile" TEXT DEFAULT '' NOT NULL, "linkedFromPublic" BOOLEAN DEFAULT FALSE NOT NULL, "transcriptConfidence" JSON DEFAULT NULL, "originalSubmission" TEXT DEFAULT '' NOT NULL, "parentSubmission" TEXT DEFAULT '' NOT NULL, "revisionNumber" NUMERIC DEFAULT 0 NOT NULL, "revisionProvenance" JSON DEFAULT NULL, "revisionReflection" TEXT DEFAULT '' NOT NULL);
CREATE TABLE `task_answer_keys` (`assignment` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `key` JSON DEFAULT NULL, `updated` TEXT DEFAULT '' NOT NULL);
CREATE TABLE `ai_feedback` (`area` TEXT DEFAULT '' NOT NULL, `assignment` TEXT DEFAULT '' NOT NULL, `attempt` NUMERIC DEFAULT 0 NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `criteria` JSON DEFAULT NULL, `evidence` TEXT DEFAULT '' NOT NULL, `extracted` JSON DEFAULT NULL, `focus` TEXT DEFAULT '' NOT NULL, `hint` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `lecturerNote` TEXT DEFAULT '' NOT NULL, `level` NUMERIC DEFAULT 0 NOT NULL, `owner` TEXT DEFAULT '' NOT NULL, `released` BOOLEAN DEFAULT FALSE NOT NULL, `review` TEXT DEFAULT '' NOT NULL, `status` TEXT DEFAULT '' NOT NULL, `submission` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL);
CREATE TABLE `check_attempts` (`area` TEXT DEFAULT '' NOT NULL, `assignment` TEXT DEFAULT '' NOT NULL, `attempt` NUMERIC DEFAULT 0 NOT NULL, `channel` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `criteria` JSON DEFAULT NULL, `evidence` TEXT DEFAULT '' NOT NULL, `extracted` JSON DEFAULT NULL, `feedback` TEXT DEFAULT '' NOT NULL, `focus` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `identityKey` TEXT DEFAULT '' NOT NULL, `owner` TEXT DEFAULT '' NOT NULL, `participantName` TEXT DEFAULT '' NOT NULL, `responseSnapshot` JSON DEFAULT NULL, `submission` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL, "level" NUMERIC DEFAULT 0 NOT NULL, "requestedNextHint" BOOLEAN DEFAULT FALSE NOT NULL, "revisionSubmitted" BOOLEAN DEFAULT FALSE NOT NULL, "revisesAttempt" TEXT DEFAULT '' NOT NULL);
CREATE TABLE `file_library` (`access` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `description` TEXT DEFAULT '' NOT NULL, `file` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `owner` TEXT DEFAULT '' NOT NULL, `size` NUMERIC DEFAULT 0 NOT NULL, `status` TEXT DEFAULT '' NOT NULL, `title` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL, "version" NUMERIC DEFAULT 0 NOT NULL, "restoredFrom" NUMERIC DEFAULT 0 NOT NULL, `course` JSON DEFAULT '[]' NOT NULL, `cpmk` JSON DEFAULT '[]' NOT NULL, `subCpmk` JSON DEFAULT '[]' NOT NULL, `session` JSON DEFAULT '[]' NOT NULL, "parseStatus" TEXT DEFAULT '' NOT NULL, "parsedChars" NUMERIC DEFAULT 0 NOT NULL, "parsedAt" TEXT DEFAULT '' NOT NULL, "contentHash" TEXT DEFAULT '' NOT NULL, "kind" TEXT DEFAULT '' NOT NULL, "restrictDownload" BOOLEAN DEFAULT FALSE NOT NULL);
CREATE TABLE `file_extractions` (`chars` NUMERIC DEFAULT 0 NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `extractedAt` TEXT DEFAULT '' NOT NULL, `extractedText` TEXT DEFAULT '' NOT NULL, `failureReason` TEXT DEFAULT '' NOT NULL, `file` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `language` TEXT DEFAULT '' NOT NULL, `owner` TEXT DEFAULT '' NOT NULL, `pages` NUMERIC DEFAULT 0 NOT NULL, `parserVersion` TEXT DEFAULT '' NOT NULL, `sourceKey` TEXT DEFAULT '' NOT NULL, `status` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL, "version" NUMERIC DEFAULT 0 NOT NULL);
CREATE TABLE `file_versions` (`chars` NUMERIC DEFAULT 0 NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `extractedAt` TEXT DEFAULT '' NOT NULL, `extractedText` TEXT DEFAULT '' NOT NULL, `failureReason` TEXT DEFAULT '' NOT NULL, `file` TEXT DEFAULT '' NOT NULL, `fileData` TEXT DEFAULT '' NOT NULL, `filename` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `language` TEXT DEFAULT '' NOT NULL, `owner` TEXT DEFAULT '' NOT NULL, `pages` NUMERIC DEFAULT 0 NOT NULL, `parserVersion` TEXT DEFAULT '' NOT NULL, `size` NUMERIC DEFAULT 0 NOT NULL, `sourceKey` TEXT DEFAULT '' NOT NULL, `status` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL, `version` NUMERIC DEFAULT 0 NOT NULL);
CREATE TABLE `file_contexts` (`created` TEXT DEFAULT '' NOT NULL, `file` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `language` TEXT DEFAULT '' NOT NULL, `owner` TEXT DEFAULT '' NOT NULL, `status` TEXT DEFAULT '' NOT NULL, `topics` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL, `version` NUMERIC DEFAULT 0 NOT NULL);
CREATE TABLE `context_sections` (`cpmk` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `file` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `label` TEXT DEFAULT '' NOT NULL, `note` TEXT DEFAULT '' NOT NULL, `order` NUMERIC DEFAULT 0 NOT NULL, `owner` TEXT DEFAULT '' NOT NULL, `pageRef` TEXT DEFAULT '' NOT NULL, `session` TEXT DEFAULT '' NOT NULL, `status` TEXT DEFAULT '' NOT NULL, `subCpmk` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL, `version` NUMERIC DEFAULT 0 NOT NULL, "practiceExcerpt" TEXT DEFAULT '' NOT NULL, "practiceSession" TEXT DEFAULT '' NOT NULL, "excerpt" TEXT DEFAULT '' NOT NULL);
CREATE TABLE `context_retrievals` (`bundleId` TEXT DEFAULT '' NOT NULL, `charCount` NUMERIC DEFAULT 0 NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `feature` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `owner` TEXT DEFAULT '' NOT NULL, `reason` TEXT DEFAULT '' NOT NULL, `requester` TEXT DEFAULT '' NOT NULL, `result` TEXT DEFAULT '' NOT NULL, `scope` JSON DEFAULT NULL, `sectionCount` NUMERIC DEFAULT 0 NOT NULL, `sources` JSON DEFAULT NULL, `updated` TEXT DEFAULT '' NOT NULL);
CREATE TABLE `lecturer_recommendations` (`action` TEXT DEFAULT '' NOT NULL, `audit` JSON DEFAULT NULL, `bundleId` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `evidence` JSON DEFAULT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `interpretation` TEXT DEFAULT '' NOT NULL, `note` TEXT DEFAULT '' NOT NULL, `observed` TEXT DEFAULT '' NOT NULL, `owner` TEXT DEFAULT '' NOT NULL, `reviewedAt` TEXT DEFAULT '' NOT NULL, `reviewedBy` TEXT DEFAULT '' NOT NULL, `scope` JSON DEFAULT NULL, `signal` TEXT DEFAULT '' NOT NULL, `status` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL);
CREATE TABLE `ai_evaluations` (`assignment` TEXT DEFAULT '' NOT NULL, `bundleId` TEXT DEFAULT '' NOT NULL, `citations` JSON DEFAULT NULL, `contextNote` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `findings` JSON DEFAULT NULL, `generatedAt` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `owner` TEXT DEFAULT '' NOT NULL, `reason` TEXT DEFAULT '' NOT NULL, `recommendedScore` NUMERIC DEFAULT 0 NOT NULL, `result` TEXT DEFAULT '' NOT NULL, `rubricBreakdown` JSON DEFAULT NULL, `status` TEXT DEFAULT '' NOT NULL, `submission` TEXT DEFAULT '' NOT NULL, `summary` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL, "reviewFindings" JSON DEFAULT NULL, "reviewedAt" TEXT DEFAULT '' NOT NULL, "rubricScores" JSON DEFAULT NULL, "finalScore" NUMERIC DEFAULT 0 NOT NULL, "scoreAdjusted" BOOLEAN DEFAULT FALSE NOT NULL, "publishedAt" TEXT DEFAULT '' NOT NULL, "scoringVersion" NUMERIC DEFAULT 0 NOT NULL, "rawOutput" TEXT DEFAULT '' NOT NULL, "model" TEXT DEFAULT '' NOT NULL, "modelVersion" TEXT DEFAULT '' NOT NULL, "promptVersion" TEXT DEFAULT '' NOT NULL, "systemPromptVersion" TEXT DEFAULT '' NOT NULL, "inputTextHash" TEXT DEFAULT '' NOT NULL, "outputHash" TEXT DEFAULT '' NOT NULL, "generationDurationMs" NUMERIC DEFAULT 0 NOT NULL, "researchSchemaVersion" NUMERIC DEFAULT 0 NOT NULL, "usedStudentText" BOOLEAN DEFAULT FALSE NOT NULL, "usedImages" BOOLEAN DEFAULT FALSE NOT NULL, "usedCourseMaterial" BOOLEAN DEFAULT FALSE NOT NULL, "usedRubric" BOOLEAN DEFAULT FALSE NOT NULL, "usedCefr" BOOLEAN DEFAULT FALSE NOT NULL, "researchSnapshot" JSON DEFAULT NULL, "generationHistory" JSON DEFAULT NULL, "reviewCriterionScores" JSON DEFAULT NULL, "reviewDraft" JSON DEFAULT NULL);
CREATE TABLE `context_suggestions` (`bundleId` TEXT DEFAULT '' NOT NULL, `course` TEXT DEFAULT '' NOT NULL, `cpmk` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `file` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `kind` TEXT DEFAULT '' NOT NULL, `label` TEXT DEFAULT '' NOT NULL, `note` TEXT DEFAULT '' NOT NULL, `owner` TEXT DEFAULT '' NOT NULL, `pageRef` TEXT DEFAULT '' NOT NULL, `review` TEXT DEFAULT '' NOT NULL, `reviewedAt` TEXT DEFAULT '' NOT NULL, `session` TEXT DEFAULT '' NOT NULL, `subCpmk` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL, `version` NUMERIC DEFAULT 0 NOT NULL);
CREATE TABLE `course_roster` (`course` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `name` TEXT DEFAULT '' NOT NULL, `nim` TEXT DEFAULT '' NOT NULL, `owner` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL, "section" TEXT DEFAULT '' NOT NULL, "angkatan" TEXT DEFAULT '' NOT NULL);
CREATE TABLE `email_verifications` (`created` TEXT DEFAULT '' NOT NULL, `email` TEXT DEFAULT '' NOT NULL, `expiresAt` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `owner` TEXT DEFAULT '' NOT NULL, `token` TEXT DEFAULT '' NOT NULL, `verified` BOOLEAN DEFAULT FALSE NOT NULL);
CREATE TABLE `password_resets` (`created` TEXT DEFAULT '' NOT NULL, `email` TEXT DEFAULT '' NOT NULL, `expiresAt` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `owner` TEXT DEFAULT '' NOT NULL, `token` TEXT DEFAULT '' NOT NULL, `used` BOOLEAN DEFAULT FALSE NOT NULL, "source" TEXT DEFAULT '' NOT NULL, "issuedBy" TEXT DEFAULT '' NOT NULL, "usedAt" TEXT DEFAULT '' NOT NULL, "claimId" TEXT DEFAULT '' NOT NULL, "invalidationReason" TEXT DEFAULT '' NOT NULL);
CREATE TABLE `roster_audit` (`action` TEXT DEFAULT '' NOT NULL, `assignment` TEXT DEFAULT '' NOT NULL, `course` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `detail` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `nim` TEXT DEFAULT '' NOT NULL, `outcome` TEXT DEFAULT '' NOT NULL, `owner` TEXT DEFAULT '' NOT NULL, `studentName` TEXT DEFAULT '' NOT NULL, "verifiedBy" TEXT DEFAULT '' NOT NULL, "noteLength" NUMERIC DEFAULT 0 NOT NULL, "student" TEXT DEFAULT '' NOT NULL, "session" TEXT DEFAULT '' NOT NULL);
CREATE TABLE `formative_reviews` (`assignment` TEXT DEFAULT '' NOT NULL, `channel` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `findings` JSON DEFAULT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `identityKey` TEXT DEFAULT '' NOT NULL, `owner` TEXT DEFAULT '' NOT NULL, `strengths` TEXT DEFAULT '' NOT NULL, `submission` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL, `weaknesses` TEXT DEFAULT '' NOT NULL);
CREATE TABLE `assistant_conversations` (`actionStatus` TEXT DEFAULT '' NOT NULL, `content` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `owner` TEXT DEFAULT '' NOT NULL, `role` TEXT DEFAULT '' NOT NULL, `toolArgs` JSON DEFAULT NULL, `toolName` TEXT DEFAULT '' NOT NULL, `toolResult` JSON DEFAULT NULL, `updated` TEXT DEFAULT '' NOT NULL);
CREATE TABLE `course_sections` (`course` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `name` TEXT DEFAULT '' NOT NULL, `owner` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL, "academicYear" TEXT DEFAULT '' NOT NULL, "semester" TEXT DEFAULT '' NOT NULL);
CREATE TABLE `attendance` (`created` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `note` TEXT DEFAULT '' NOT NULL, `owner` TEXT DEFAULT '' NOT NULL, `roster` TEXT DEFAULT '' NOT NULL, `section` TEXT DEFAULT '' NOT NULL, `session` TEXT DEFAULT '' NOT NULL, `status` TEXT DEFAULT '' NOT NULL, `student` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL);
CREATE TABLE `ai_feedback_items` (`adjudicationStatus` TEXT DEFAULT '' NOT NULL, `aiCategory` TEXT DEFAULT '' NOT NULL, `aiConfidence` NUMERIC DEFAULT 0 NOT NULL, `aiCorrection` TEXT DEFAULT '' NOT NULL, `aiCriterion` TEXT DEFAULT '' NOT NULL, `aiExplanation` TEXT DEFAULT '' NOT NULL, `aiNote` TEXT DEFAULT '' NOT NULL, `aiSeverity` TEXT DEFAULT '' NOT NULL, `aiSubcategory` TEXT DEFAULT '' NOT NULL, `anchorValid` BOOLEAN DEFAULT FALSE NOT NULL, `assignment` TEXT DEFAULT '' NOT NULL, `completenessJudgment` TEXT DEFAULT '' NOT NULL, `correctionJudgment` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `detectionJudgment` TEXT DEFAULT '' NOT NULL, `errorPresent` TEXT DEFAULT '' NOT NULL, `evaluation` TEXT DEFAULT '' NOT NULL, `explanationJudgment` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `matchedReferenceId` TEXT DEFAULT '' NOT NULL, `necessityJudgment` TEXT DEFAULT '' NOT NULL, `origin` TEXT DEFAULT '' NOT NULL, `owner` TEXT DEFAULT '' NOT NULL, `parentAiFindingId` TEXT DEFAULT '' NOT NULL, `pedagogicalJudgment` TEXT DEFAULT '' NOT NULL, `quote` TEXT DEFAULT '' NOT NULL, `quoteEnd` NUMERIC DEFAULT 0 NOT NULL, `quoteStart` NUMERIC DEFAULT 0 NOT NULL, `referenceCategory` TEXT DEFAULT '' NOT NULL, `referenceCorrection` TEXT DEFAULT '' NOT NULL, `referenceExplanation` TEXT DEFAULT '' NOT NULL, `referenceSeverity` TEXT DEFAULT '' NOT NULL, `referenceSubcategory` TEXT DEFAULT '' NOT NULL, `reviewedAt` TEXT DEFAULT '' NOT NULL, `reviewer` TEXT DEFAULT '' NOT NULL, `reviewerNote` TEXT DEFAULT '' NOT NULL, `submission` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL, "raterJudgments" JSON DEFAULT NULL, "anchorError" TEXT DEFAULT '' NOT NULL);
CREATE TABLE `feedback_revisions` (`assignment` TEXT DEFAULT '' NOT NULL, `attributionStatus` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `feedbackAttempt` TEXT DEFAULT '' NOT NULL, `hintLevelsUsed` JSON DEFAULT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `identityKey` TEXT DEFAULT '' NOT NULL, `numberOfHints` NUMERIC DEFAULT 0 NOT NULL, `originalSubmission` TEXT DEFAULT '' NOT NULL, `owner` TEXT DEFAULT '' NOT NULL, `participantName` TEXT DEFAULT '' NOT NULL, `revisionAttempt` TEXT DEFAULT '' NOT NULL, `revisionSubmission` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL);
CREATE TABLE `feedback_uptake` (`afterRevisionStatus` TEXT DEFAULT '' NOT NULL, `assignment` TEXT DEFAULT '' NOT NULL, `beforeRevisionStatus` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `feedbackAttempt` TEXT DEFAULT '' NOT NULL, `feedbackRevision` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `identityKey` TEXT DEFAULT '' NOT NULL, `originalSubmission` TEXT DEFAULT '' NOT NULL, `owner` TEXT DEFAULT '' NOT NULL, `revisionSubmission` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL, `uptakeJudgment` TEXT DEFAULT '' NOT NULL, `uptakeNote` TEXT DEFAULT '' NOT NULL, `uptakeReviewedAt` TEXT DEFAULT '' NOT NULL);
CREATE TABLE `personalization_logs` (`assignment` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `feedbackItemId` TEXT DEFAULT '' NOT NULL, `feedbackStrategy` TEXT DEFAULT '' NOT NULL, `generatedAt` TEXT DEFAULT '' NOT NULL, `hintLevel` NUMERIC DEFAULT 0 NOT NULL, `historicalObservationCount` NUMERIC DEFAULT 0 NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `learnerKey` TEXT DEFAULT '' NOT NULL, `learnerProfileVersion` TEXT DEFAULT '' NOT NULL, `model` TEXT DEFAULT '' NOT NULL, `modelVersion` TEXT DEFAULT '' NOT NULL, `owner` TEXT DEFAULT '' NOT NULL, `personalizationEnabled` BOOLEAN DEFAULT FALSE NOT NULL, `promptVersion` TEXT DEFAULT '' NOT NULL, `relevantCategories` JSON DEFAULT NULL, "feedbackMode" TEXT DEFAULT '' NOT NULL, "personalizationThreshold" NUMERIC DEFAULT 0 NOT NULL);
CREATE TABLE `assistant_sessions` (`created` TEXT DEFAULT '' NOT NULL, `entityId` TEXT DEFAULT '' NOT NULL, `entityType` TEXT DEFAULT '' NOT NULL, `feature` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `lastMessageAt` TEXT DEFAULT '' NOT NULL, `messageCount` NUMERIC DEFAULT 0 NOT NULL, `owner` TEXT DEFAULT '' NOT NULL, `status` TEXT DEFAULT '' NOT NULL, `structuredContext` JSON DEFAULT NULL, `summary` TEXT DEFAULT '' NOT NULL, `title` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL, "summaryVersion" NUMERIC DEFAULT 0 NOT NULL, "lastCompactedMessageId" TEXT DEFAULT '' NOT NULL, "estimatedTokens" NUMERIC DEFAULT 0 NOT NULL);
CREATE TABLE `assistant_messages` (`actionStatus` TEXT DEFAULT '' NOT NULL, `content` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `owner` TEXT DEFAULT '' NOT NULL, `role` TEXT DEFAULT '' NOT NULL, `session` TEXT DEFAULT '' NOT NULL, `tokenEstimate` NUMERIC DEFAULT 0 NOT NULL, `toolArgs` JSON DEFAULT NULL, `toolName` TEXT DEFAULT '' NOT NULL, `toolResult` JSON DEFAULT NULL, `updated` TEXT DEFAULT '' NOT NULL);
CREATE TABLE `assistant_tool_audits` (`args` JSON DEFAULT NULL, `confirmationState` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `durationMs` NUMERIC DEFAULT 0 NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `message` TEXT DEFAULT '' NOT NULL, `owner` TEXT DEFAULT '' NOT NULL, `resultMeta` JSON DEFAULT NULL, `session` TEXT DEFAULT '' NOT NULL, `status` TEXT DEFAULT '' NOT NULL, `tool` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL);
CREATE TABLE `student_assistant_chats` (`assignment` TEXT DEFAULT '' NOT NULL, `course` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `hintLevel` NUMERIC DEFAULT 0 NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `messages` JSON DEFAULT NULL, `owner` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL);
CREATE TABLE `student_assistant_tool_audits` (`assignment` TEXT DEFAULT '' NOT NULL, `capability` TEXT DEFAULT '' NOT NULL, `course` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `errorMessage` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `owner` TEXT DEFAULT '' NOT NULL, `params` JSON DEFAULT NULL, `result` TEXT DEFAULT '' NOT NULL, `tool` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL);
CREATE TABLE `ai_usage_events` (`allowed` BOOLEAN DEFAULT FALSE NOT NULL, `assignment` TEXT DEFAULT '' NOT NULL, `capability` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `denialReason` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `owner` TEXT DEFAULT '' NOT NULL, `role` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL, `usageWeight` NUMERIC DEFAULT 0 NOT NULL);
CREATE TABLE `grade_components` (`assignment` TEXT DEFAULT '' NOT NULL, `course` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `description` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `kind` TEXT DEFAULT '' NOT NULL, `maxScore` NUMERIC DEFAULT 0 NOT NULL, `name` TEXT DEFAULT '' NOT NULL, `order` NUMERIC DEFAULT 0 NOT NULL, `owner` TEXT DEFAULT '' NOT NULL, `status` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL, `weight` NUMERIC DEFAULT 0 NOT NULL, "sourceType" TEXT DEFAULT '' NOT NULL, "bonusMax" NUMERIC DEFAULT 0 NOT NULL, "attendanceLateCredit" NUMERIC DEFAULT 0 NOT NULL, "attendanceExcusedCredit" NUMERIC DEFAULT 0 NOT NULL, "chapters" JSON DEFAULT NULL, "revision" NUMERIC DEFAULT 0 NOT NULL);
CREATE TABLE `grade_entries` (`component` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `note` TEXT DEFAULT '' NOT NULL, `owner` TEXT DEFAULT '' NOT NULL, `source` TEXT DEFAULT '' NOT NULL, `student` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL, "chapters" JSON DEFAULT NULL, "revision" NUMERIC DEFAULT 0 NOT NULL, "value" JSON DEFAULT NULL);
CREATE TABLE `grade_publications` (`course` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `note` TEXT DEFAULT '' NOT NULL, `owner` TEXT DEFAULT '' NOT NULL, `publishedAt` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL);
CREATE TABLE `grade_overrides` (`course` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `note` TEXT DEFAULT '' NOT NULL, `owner` TEXT DEFAULT '' NOT NULL, `student` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL, `value` NUMERIC DEFAULT 0 NOT NULL, "revision" NUMERIC DEFAULT 0 NOT NULL);
CREATE TABLE `research_rater_assignments` (`active` BOOLEAN DEFAULT FALSE NOT NULL, `assignment` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `reviewer` TEXT DEFAULT '' NOT NULL, `round` TEXT DEFAULT '' NOT NULL);
CREATE TABLE `research_annotation_locks` (`id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `key` TEXT DEFAULT '' NOT NULL);
CREATE INDEX idx__collections_type on `_collections` (`type`);
CREATE INDEX `idx_mfas_collectionRef_recordRef` ON `_mfas` (
  `collectionRef`,
  `recordRef`
);
CREATE INDEX `idx_otps_collectionRef_recordRef` ON `_otps` (
  `collectionRef`,
  `recordRef`
);
CREATE UNIQUE INDEX `idx_externalAuths_record_provider` ON `_externalAuths` (
  `collectionRef`,
  `recordRef`,
  `provider`
);
CREATE UNIQUE INDEX `idx_externalAuths_collection_provider` ON `_externalAuths` (
  `collectionRef`,
  `provider`,
  `providerId`
);
CREATE UNIQUE INDEX `idx_authOrigins_unique_pairs` ON `_authOrigins` (
  `collectionRef`,
  `recordRef`,
  `fingerprint`
);
CREATE UNIQUE INDEX `idx_tokenKey_pbc_3142635823` ON `_superusers` (`tokenKey`);
CREATE UNIQUE INDEX `idx_email_pbc_3142635823` ON `_superusers` (`email`) WHERE `email` != '';
CREATE INDEX `idx_WPAhfnyyQ7` ON `_integratedAiMessages` (`userId`);
CREATE INDEX `idx_cpl_course` ON `cpl` (`course`);
CREATE INDEX `idx_sub_cpmk_course` ON `sub_cpmk` (`course`);
CREATE INDEX `idx_topics_course` ON `topics` (`course`);
CREATE INDEX `idx_resources_course` ON `course_resources` (`course`);
CREATE INDEX `idx_resources_session` ON `course_resources` (`session`);
CREATE UNIQUE INDEX `idx_task_keys_assignment` ON `task_answer_keys` (`assignment`);
CREATE INDEX `idx_ai_feedback_submission` ON `ai_feedback` (`submission`);
CREATE INDEX `idx_ai_feedback_assignment` ON `ai_feedback` (`assignment`);
CREATE INDEX `idx_file_versions_file` ON `file_versions` (`file`);
CREATE UNIQUE INDEX `idx_file_versions_unique` ON `file_versions` (
  `file`,
  `version`
);
CREATE UNIQUE INDEX `idx_file_extractions_file` ON `file_extractions` (`file`);
CREATE UNIQUE INDEX `idx_file_contexts_file` ON `file_contexts` (`file`);
CREATE INDEX `idx_context_retrievals_owner` ON `context_retrievals` (`owner`);
CREATE INDEX `idx_context_retrievals_feature` ON `context_retrievals` (`feature`);
CREATE INDEX `idx_lecturer_recs_owner` ON `lecturer_recommendations` (`owner`);
CREATE INDEX `idx_lecturer_recs_status` ON `lecturer_recommendations` (`status`);
CREATE INDEX `idx_context_suggestions_file` ON `context_suggestions` (`file`);
CREATE INDEX `idx_context_suggestions_review` ON `context_suggestions` (`review`);
CREATE UNIQUE INDEX `idx_email_verifications_token` ON `email_verifications` (`token`);
CREATE UNIQUE INDEX `idx_formative_reviews_key` ON `formative_reviews` (
  `assignment`,
  `identityKey`
);
CREATE INDEX `idx_enrollments_owner` ON `enrollments` (`owner`);
CREATE UNIQUE INDEX `idx_enrollments_unique` ON `enrollments` (
  `owner`,
  `course`
);
CREATE INDEX `idx_courses_owner` ON `courses` (`owner`);
CREATE INDEX `idx_cpmk_course` ON `cpmk` (`course`);
CREATE INDEX `idx_collab_course` ON `collaborative_tasks` (`course`);
CREATE INDEX `idx_check_attempts_assignment` ON `check_attempts` (`assignment`);
CREATE INDEX `idx_check_attempts_identity` ON `check_attempts` (
  `assignment`,
  `identityKey`
);
CREATE INDEX `idx_feedback_revisions_assignment` ON `feedback_revisions` (`assignment`);
CREATE INDEX `idx_feedback_revisions_attempt` ON `feedback_revisions` (`feedbackAttempt`);
CREATE UNIQUE INDEX `idx_feedback_revisions_attempt_revision` ON `feedback_revisions` (
  `feedbackAttempt`,
  `revisionAttempt`
) WHERE revisionAttempt != '';
CREATE UNIQUE INDEX `idx_feedback_uptake_revision` ON `feedback_uptake` (`feedbackRevision`);
CREATE INDEX `idx_feedback_uptake_assignment` ON `feedback_uptake` (`assignment`);
CREATE INDEX `idx_personalization_logs_assignment` ON `personalization_logs` (`assignment`);
CREATE INDEX `idx_personalization_logs_learner` ON `personalization_logs` (`learnerKey`);
CREATE INDEX `idx_assistant_messages_session` ON `assistant_messages` (`session`);
CREATE INDEX `idx_assistant_messages_owner` ON `assistant_messages` (`owner`);
CREATE INDEX `idx_assistant_sessions_owner` ON `assistant_sessions` (`owner`);
CREATE INDEX `idx_assistant_sessions_status` ON `assistant_sessions` (`status`);
CREATE INDEX `idx_assistant_tool_audits_session` ON `assistant_tool_audits` (`session`);
CREATE INDEX `idx_assistant_tool_audits_owner` ON `assistant_tool_audits` (`owner`);
CREATE INDEX `idx_assistant_tool_audits_tool` ON `assistant_tool_audits` (`tool`);
CREATE UNIQUE INDEX `idx_tokenKey__pb_users_auth_` ON `users` (`tokenKey`);
CREATE UNIQUE INDEX `idx_email__pb_users_auth_` ON `users` (`email`) WHERE `email` != '';
CREATE UNIQUE INDEX `idx_users_nim` ON `users` (`nim`) WHERE `nim` != '';
CREATE UNIQUE INDEX `idx_student_assistant_owner_assignment` ON `student_assistant_chats` (
  `owner`,
  `assignment`
);
CREATE INDEX `idx_student_assistant_assignment` ON `student_assistant_chats` (`assignment`);
CREATE INDEX `idx_student_tool_audits_owner` ON `student_assistant_tool_audits` (`owner`);
CREATE INDEX `idx_student_tool_audits_assignment` ON `student_assistant_tool_audits` (`assignment`);
CREATE INDEX `idx_student_tool_audits_tool` ON `student_assistant_tool_audits` (`tool`);
CREATE INDEX `idx_ai_usage_events_owner` ON `ai_usage_events` (`owner`);
CREATE INDEX `idx_ai_usage_events_created` ON `ai_usage_events` (`created`);
CREATE INDEX `idx_ai_usage_events_allowed` ON `ai_usage_events` (`allowed`);
CREATE UNIQUE INDEX `idx_grade_publications_course` ON `grade_publications` (`course`);
CREATE UNIQUE INDEX `idx_research_assignment_reviewer` ON `research_rater_assignments` (
  `assignment`,
  `reviewer`
);
CREATE UNIQUE INDEX `idx_research_assignment_round` ON `research_rater_assignments` (
  `assignment`,
  `round`
);
CREATE UNIQUE INDEX `idx_research_annotation_lock` ON `research_annotation_locks` (`key`);
CREATE INDEX `idx_ai_feedback_items_evaluation` ON `ai_feedback_items` (`evaluation`);
CREATE INDEX `idx_ai_feedback_items_submission` ON `ai_feedback_items` (`submission`);
CREATE INDEX `idx_ai_feedback_items_assignment` ON `ai_feedback_items` (`assignment`);
CREATE INDEX `idx_ai_feedback_items_owner` ON `ai_feedback_items` (`owner`);
CREATE UNIQUE INDEX `idx_research_ai_finding` ON `ai_feedback_items` (
  `evaluation`,
  `parentAiFindingId`
) WHERE origin = 'ai' AND parentAiFindingId != '';
CREATE TABLE `personal_practice_settings` (`course` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `enabled` BOOLEAN DEFAULT FALSE NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `language` TEXT DEFAULT '' NOT NULL, `level` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL);
CREATE UNIQUE INDEX `idx_personal_practice_course` ON `personal_practice_settings` (`course`);
CREATE TABLE `personal_practice_rounds` (`activeKey` TEXT DEFAULT '' NOT NULL, `course` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `payload` JSON DEFAULT NULL, `preview` BOOLEAN DEFAULT FALSE NOT NULL, `status` TEXT DEFAULT '' NOT NULL, `student` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL);
CREATE UNIQUE INDEX `idx_personal_practice_active` ON `personal_practice_rounds` (`activeKey`) WHERE activeKey != '';
CREATE INDEX `idx_personal_practice_student` ON `personal_practice_rounds` (
  `student`,
  `course`,
  `created`
);
CREATE TABLE `personal_practice_attempts` (`answer` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `ordinal` NUMERIC DEFAULT 0 NOT NULL, `result` JSON DEFAULT NULL, `round` TEXT DEFAULT '' NOT NULL, `status` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL);
CREATE UNIQUE INDEX `idx_personal_practice_answer` ON `personal_practice_attempts` (
  `round`,
  `ordinal`
);
CREATE TABLE `personal_practice_reports` (`created` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `ordinal` NUMERIC DEFAULT 0 NOT NULL, `reason` TEXT DEFAULT '' NOT NULL, `round` TEXT DEFAULT '' NOT NULL);
CREATE UNIQUE INDEX `idx_personal_practice_report` ON `personal_practice_reports` (
  `round`,
  `ordinal`
);
CREATE INDEX `idx_assessments_course` ON `assessments` (`course`);
CREATE INDEX `idx_sessions_course` ON `class_sessions` (`course`);
CREATE UNIQUE INDEX `idx_attendance_session_roster` ON `attendance` (
  `session`,
  `roster`
);
CREATE INDEX `idx_attendance_session` ON `attendance` (`session`);
CREATE INDEX `idx_attendance_student` ON `attendance` (`student`);
CREATE TABLE `participation_awards` (`id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, "session" TEXT DEFAULT '' NOT NULL, "roster" TEXT DEFAULT '' NOT NULL, "owner" TEXT DEFAULT '' NOT NULL, "student" TEXT DEFAULT '' NOT NULL, "points" NUMERIC DEFAULT 0 NOT NULL, "reason" TEXT DEFAULT '' NOT NULL, "note" TEXT DEFAULT '' NOT NULL, "revoked" BOOLEAN DEFAULT FALSE NOT NULL, "created" TEXT DEFAULT '' NOT NULL, "updated" TEXT DEFAULT '' NOT NULL);
CREATE TABLE `student_learning_profiles` (`aiPersonalization` BOOLEAN DEFAULT FALSE NOT NULL, `confidence` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `explanationLanguage` TEXT DEFAULT '' NOT NULL, `goals` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `priorExperience` TEXT DEFAULT '' NOT NULL, `shareWithLecturer` BOOLEAN DEFAULT FALSE NOT NULL, `student` TEXT DEFAULT '' NOT NULL, `supportPreference` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL, "currentGoal" TEXT DEFAULT '' NOT NULL);
CREATE UNIQUE INDEX `idx_student_learning_profiles_student` ON `student_learning_profiles` (`student`);
CREATE TABLE `personal_practice_interactions` (`attempt` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `kind` TEXT DEFAULT '' NOT NULL, `verdict` TEXT DEFAULT '' NOT NULL);
CREATE INDEX `idx_practice_interactions_attempt` ON `personal_practice_interactions` (
  `attempt`,
  `kind`,
  `created`
);
CREATE TABLE `agent_tasks` (`activeKey` TEXT DEFAULT '' NOT NULL, `approvedRevision` NUMERIC DEFAULT 0 NOT NULL, `attempts` NUMERIC DEFAULT 0 NOT NULL, `course` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `credential` TEXT DEFAULT '' NOT NULL, `error` TEXT DEFAULT '' NOT NULL, `goal` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `kind` TEXT DEFAULT '' NOT NULL, `lease` TEXT DEFAULT '' NOT NULL, `leaseUntil` TEXT DEFAULT '' NOT NULL, `owner` TEXT DEFAULT '' NOT NULL, `payload` JSON DEFAULT NULL, `result` JSON DEFAULT NULL, `revision` NUMERIC DEFAULT 0 NOT NULL, `status` TEXT DEFAULT '' NOT NULL, `steps` JSON DEFAULT NULL, `updated` TEXT DEFAULT '' NOT NULL);
CREATE UNIQUE INDEX `idx_agent_tasks_active` ON `agent_tasks` (`activeKey`) WHERE activeKey != '';
CREATE INDEX `idx_agent_tasks_queue` ON `agent_tasks` (
  `status`,
  `leaseUntil`
);
CREATE INDEX `idx_agent_tasks_owner` ON `agent_tasks` (
  `owner`,
  `created`
);
CREATE TABLE `assistant_lesson_plans` (`course` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `owner` TEXT DEFAULT '' NOT NULL, `plan` JSON DEFAULT NULL, `task` TEXT DEFAULT '' NOT NULL, `title` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL, "session" TEXT DEFAULT '' NOT NULL, "revision" NUMERIC DEFAULT 0 NOT NULL, "status" TEXT DEFAULT '' NOT NULL, "lastEditor" TEXT DEFAULT '' NOT NULL);
CREATE TABLE `agent_task_events` (`action` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `owner` TEXT DEFAULT '' NOT NULL, `revision` NUMERIC DEFAULT 0 NOT NULL, `status` TEXT DEFAULT '' NOT NULL, `task` TEXT DEFAULT '' NOT NULL);
CREATE INDEX `idx_agent_events_task` ON `agent_task_events` (
  `task`,
  `created`
);
CREATE UNIQUE INDEX `idx_assistant_lesson_task` ON `assistant_lesson_plans` (`task`) WHERE task != '';
CREATE UNIQUE INDEX `idx_lesson_session` ON `assistant_lesson_plans` (`session`) WHERE session != '';
CREATE TABLE `lesson_plan_revisions` (`created` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `lessonPlan` TEXT DEFAULT '' NOT NULL, `origin` TEXT DEFAULT '' NOT NULL, `owner` TEXT DEFAULT '' NOT NULL, `revision` NUMERIC DEFAULT 0 NOT NULL, `snapshot` JSON DEFAULT NULL);
CREATE UNIQUE INDEX `idx_lesson_revision` ON `lesson_plan_revisions` (
  `lessonPlan`,
  `revision`
);
CREATE TABLE `student_conversation_reflections` (`completedAt` TEXT DEFAULT '' NOT NULL, `course` TEXT DEFAULT '' NOT NULL, `courseTitle` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `language` TEXT DEFAULT '' NOT NULL, `level` TEXT DEFAULT '' NOT NULL, `owner` TEXT DEFAULT '' NOT NULL, `reflection` JSON DEFAULT NULL, `scenario` TEXT DEFAULT '' NOT NULL, `sessionKey` TEXT DEFAULT '' NOT NULL, `transcript` JSON DEFAULT NULL, `updated` TEXT DEFAULT '' NOT NULL);
CREATE UNIQUE INDEX `idx_student_conversation_reflection_session` ON `student_conversation_reflections` (
  `owner`,
  `sessionKey`
);
CREATE INDEX `idx_student_conversation_reflection_created` ON `student_conversation_reflections` (
  `owner`,
  `created`
);
CREATE INDEX `idx_assignments_course` ON `assignments` (`course`);
CREATE INDEX `idx_assignments_parent` ON `assignments` (`parentAssignment`);
CREATE INDEX `idx_submissions_assignment` ON `assignment_submissions` (`assignment`);
CREATE INDEX `idx_submissions_owner` ON `assignment_submissions` (`owner`);
CREATE INDEX `idx_course_sections_course` ON `course_sections` (`course`);
CREATE UNIQUE INDEX `idx_course_roster_course_nim` ON `course_roster` (
  `course`,
  `nim`
);
CREATE INDEX `idx_course_roster_course` ON `course_roster` (`course`);
CREATE TABLE `ai_providers` (`baseUrl` TEXT DEFAULT '' NOT NULL, `capabilities` JSON DEFAULT NULL, `created` TEXT DEFAULT '' NOT NULL, `enabled` BOOLEAN DEFAULT FALSE NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `isDefault` BOOLEAN DEFAULT FALSE NOT NULL, `kind` TEXT DEFAULT '' NOT NULL, `label` TEXT DEFAULT '' NOT NULL, `models` JSON DEFAULT NULL, `owner` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL);
CREATE INDEX `idx_ai_providers_owner` ON `ai_providers` (
  `owner`,
  `created`
);
CREATE UNIQUE INDEX `idx_ai_providers_one_default` ON `ai_providers` (`owner`) WHERE isDefault = true;
CREATE TABLE `ai_provider_secrets` (`ciphertext` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `last4` TEXT DEFAULT '' NOT NULL, `owner` TEXT DEFAULT '' NOT NULL, `provider` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL);
CREATE UNIQUE INDEX `idx_ai_provider_secrets_provider` ON `ai_provider_secrets` (`provider`);
CREATE TABLE `ai_model_prefs` (`created` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `model` TEXT DEFAULT '' NOT NULL, `owner` TEXT DEFAULT '' NOT NULL, `provider` TEXT DEFAULT '' NOT NULL, `surface` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL);
CREATE INDEX `idx_context_sections_file` ON `context_sections` (`file`);
CREATE UNIQUE INDEX `idx_ai_model_prefs_owner_surface` ON `ai_model_prefs` (
  `owner`,
  `surface`
);
CREATE TABLE `scheduled_classes` (`course` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `endsAt` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `instructions` TEXT DEFAULT '' NOT NULL, `joinUntil` TEXT DEFAULT '' NOT NULL, `lateAfterMin` NUMERIC DEFAULT 0 NOT NULL, `owner` TEXT DEFAULT '' NOT NULL, `releaseResults` BOOLEAN DEFAULT FALSE NOT NULL, `revision` NUMERIC DEFAULT 0 NOT NULL, `section` TEXT DEFAULT '' NOT NULL, `session` TEXT DEFAULT '' NOT NULL, `startsAt` TEXT DEFAULT '' NOT NULL, `status` TEXT DEFAULT '' NOT NULL, `title` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL, "academicSnapshot" JSON DEFAULT NULL);
CREATE TABLE `scheduled_class_activities` (`class` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `kind` TEXT DEFAULT '' NOT NULL, `minutes` NUMERIC DEFAULT 0 NOT NULL, `position` NUMERIC DEFAULT 0 NOT NULL, `required` BOOLEAN DEFAULT FALSE NOT NULL, `snapshot` JSON DEFAULT NULL, `title` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL, `materials` JSON DEFAULT '[]' NOT NULL, `cpmks` JSON DEFAULT '[]' NOT NULL, `subCpmks` JSON DEFAULT '[]' NOT NULL);
CREATE TABLE `scheduled_class_participants` (`checkedInAt` TEXT DEFAULT '' NOT NULL, `class` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `lastSeenAt` TEXT DEFAULT '' NOT NULL, `roster` TEXT DEFAULT '' NOT NULL, `student` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL);
CREATE UNIQUE INDEX `idx_scheduled_participant` ON `scheduled_class_participants` (
  `class`,
  `student`
);
CREATE TABLE `scheduled_activity_attempts` (`activity` TEXT DEFAULT '' NOT NULL, `answers` JSON DEFAULT NULL, `class` TEXT DEFAULT '' NOT NULL, `complete` BOOLEAN DEFAULT FALSE NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `finalizedAt` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `lastRequest` TEXT DEFAULT '' NOT NULL, `revision` NUMERIC DEFAULT 0 NOT NULL, `savedAt` TEXT DEFAULT '' NOT NULL, `score` NUMERIC DEFAULT 0 NOT NULL, `status` TEXT DEFAULT '' NOT NULL, `student` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL);
CREATE UNIQUE INDEX `idx_scheduled_attempt` ON `scheduled_activity_attempts` (
  `activity`,
  `student`
);
CREATE INDEX `idx_scheduled_attempt_status` ON `scheduled_activity_attempts` (`status`);
CREATE TABLE `scheduled_class_events` (`action` TEXT DEFAULT '' NOT NULL, `actor` TEXT DEFAULT '' NOT NULL, `class` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `detail` JSON DEFAULT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `updated` TEXT DEFAULT '' NOT NULL);
CREATE UNIQUE INDEX `idx_scheduled_session` ON `scheduled_classes` (`session`);
CREATE INDEX `idx_file_library_owner` ON `file_library` (`owner`);
CREATE INDEX `idx_file_library_course` ON `file_library` (`course`);
CREATE INDEX `idx_file_library_owner_status` ON `file_library` (
  `owner`,
  `parseStatus`
);
CREATE INDEX `idx_file_library_owner_created` ON `file_library` (
  `owner`,
  `created`
);
CREATE INDEX `idx_file_library_hash` ON `file_library` (`contentHash`);
CREATE TABLE `grade_releases` (`course` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `inputsHash` TEXT DEFAULT '' NOT NULL, `owner` TEXT DEFAULT '' NOT NULL, `publishedAt` TEXT DEFAULT '' NOT NULL, `reason` TEXT DEFAULT '' NOT NULL, `revision` NUMERIC DEFAULT 0 NOT NULL, `status` TEXT DEFAULT '' NOT NULL, `summary` JSON DEFAULT NULL, `updated` TEXT DEFAULT '' NOT NULL);
CREATE INDEX `idx_grade_releases_course` ON `grade_releases` (`course`);
CREATE INDEX `idx_grade_releases_owner` ON `grade_releases` (`owner`);
CREATE TABLE `grade_release_items` (`complete` BOOLEAN DEFAULT FALSE NOT NULL, `components` JSON DEFAULT NULL, `created` TEXT DEFAULT '' NOT NULL, `finalScore` NUMERIC DEFAULT 0 NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `letterGrade` TEXT DEFAULT '' NOT NULL, `override` JSON DEFAULT NULL, `release` TEXT DEFAULT '' NOT NULL, `student` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL);
CREATE UNIQUE INDEX `idx_grade_release_items_pair` ON `grade_release_items` (
  `release`,
  `student`
);
CREATE INDEX `idx_grade_release_items_release` ON `grade_release_items` (`release`);
CREATE TABLE `grade_change_sets` (`approvedAt` TEXT DEFAULT '' NOT NULL, `approvedBy` TEXT DEFAULT '' NOT NULL, `approvedHash` TEXT DEFAULT '' NOT NULL, `approvedRevision` NUMERIC DEFAULT 0 NOT NULL, `course` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `expiresAt` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `operationKey` TEXT DEFAULT '' NOT NULL, `owner` TEXT DEFAULT '' NOT NULL, `payload` JSON DEFAULT NULL, `payloadHash` TEXT DEFAULT '' NOT NULL, `requestHash` TEXT DEFAULT '' NOT NULL, `result` JSON DEFAULT NULL, `reverts` TEXT DEFAULT '' NOT NULL, `revision` NUMERIC DEFAULT 0 NOT NULL, `source` TEXT DEFAULT '' NOT NULL, `status` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL);
CREATE UNIQUE INDEX `idx_grade_change_operation` ON `grade_change_sets` (
  `owner`,
  `operationKey`
);
CREATE INDEX `idx_grade_changes_course` ON `grade_change_sets` (
  `course`,
  `created`
);
CREATE TABLE `grade_change_items` (`changeSet` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `owner` TEXT DEFAULT '' NOT NULL, `position` NUMERIC DEFAULT 0 NOT NULL, `snapshot` JSON DEFAULT NULL, `updated` TEXT DEFAULT '' NOT NULL);
CREATE UNIQUE INDEX `idx_grade_change_item` ON `grade_change_items` (
  `changeSet`,
  `position`
);
CREATE TABLE `grade_change_events` (`action` TEXT DEFAULT '' NOT NULL, `actor` TEXT DEFAULT '' NOT NULL, `changeSet` TEXT DEFAULT '' NOT NULL, `course` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `operationKey` TEXT DEFAULT '' NOT NULL, `owner` TEXT DEFAULT '' NOT NULL, `snapshot` JSON DEFAULT NULL, `source` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL);
CREATE INDEX `idx_grade_change_events_set` ON `grade_change_events` (
  `changeSet`,
  `created`
);
CREATE INDEX `idx_grade_components_course` ON `grade_components` (`course`);
CREATE INDEX `idx_grade_components_owner` ON `grade_components` (`owner`);
CREATE UNIQUE INDEX `idx_grade_overrides_pair` ON `grade_overrides` (
  `course`,
  `student`
);
CREATE UNIQUE INDEX `idx_grade_entries_pair` ON `grade_entries` (
  `component`,
  `student`
);
CREATE INDEX `idx_grade_entries_component` ON `grade_entries` (`component`);
CREATE TABLE `scheduled_grading_settings` (`id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, "class" TEXT DEFAULT '' NOT NULL, "activity" TEXT DEFAULT '' NOT NULL, "revision" NUMERIC DEFAULT 0 NOT NULL, "mode" TEXT DEFAULT '' NOT NULL, "maxPoints" NUMERIC DEFAULT 0 NOT NULL, "criteria" JSON DEFAULT NULL, "created" TEXT DEFAULT '' NOT NULL, "updated" TEXT DEFAULT '' NOT NULL);
CREATE UNIQUE INDEX `idx_scheduled_grading_setting` ON `scheduled_grading_settings` (
  `class`,
  `activity`
);
CREATE TABLE `scheduled_assessments` (`id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, "class" TEXT DEFAULT '' NOT NULL, "activity" TEXT DEFAULT '' NOT NULL, "attempt" TEXT DEFAULT '' NOT NULL, "student" TEXT DEFAULT '' NOT NULL, "revision" NUMERIC DEFAULT 0 NOT NULL, "attemptRevision" NUMERIC DEFAULT 0 NOT NULL, "settingsRevision" NUMERIC DEFAULT 0 NOT NULL, "publishedRevision" NUMERIC DEFAULT 0 NOT NULL, "status" TEXT DEFAULT '' NOT NULL, "points" NUMERIC DEFAULT 0 NOT NULL, "criterionScores" JSON DEFAULT NULL, "feedback" TEXT DEFAULT '' NOT NULL, "published" JSON DEFAULT NULL, "created" TEXT DEFAULT '' NOT NULL, "updated" TEXT DEFAULT '' NOT NULL, "answerOverrides" JSON DEFAULT NULL, "reviewFindings" JSON DEFAULT NULL);
CREATE TABLE `builder_documents` (`id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, "owner" TEXT DEFAULT '' NOT NULL, "course" TEXT DEFAULT '' NOT NULL, "title" TEXT DEFAULT '' NOT NULL, "kind" TEXT DEFAULT '' NOT NULL, "revision" NUMERIC DEFAULT 0 NOT NULL, "document" JSON DEFAULT NULL, "creationKey" TEXT DEFAULT '' NOT NULL, "lastSaveId" TEXT DEFAULT '' NOT NULL, "created" TEXT DEFAULT '' NOT NULL, "updated" TEXT DEFAULT '' NOT NULL, "deleted" BOOLEAN DEFAULT FALSE NOT NULL);
CREATE TABLE `builder_private_keys` (`id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, "document" TEXT DEFAULT '' NOT NULL, "keys" JSON DEFAULT NULL);
CREATE UNIQUE INDEX `idx_builder_keys_document` ON `builder_private_keys` (`document`);
CREATE TABLE `builder_saved_items` (`id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, "owner" TEXT DEFAULT '' NOT NULL, "course" TEXT DEFAULT '' NOT NULL, "document" TEXT DEFAULT '' NOT NULL, "kind" TEXT DEFAULT '' NOT NULL, "title" TEXT DEFAULT '' NOT NULL, "revision" NUMERIC DEFAULT 0 NOT NULL, "envelope" JSON DEFAULT NULL, "commandId" TEXT DEFAULT '' NOT NULL, "created" TEXT DEFAULT '' NOT NULL);
CREATE UNIQUE INDEX `idx_builder_saved_command` ON `builder_saved_items` (
  `owner`,
  `commandId`
);
CREATE TABLE `builder_versions` (`id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, "document" TEXT DEFAULT '' NOT NULL, "owner" TEXT DEFAULT '' NOT NULL, "course" TEXT DEFAULT '' NOT NULL, "revision" NUMERIC DEFAULT 0 NOT NULL, "commandId" TEXT DEFAULT '' NOT NULL, "content" JSON DEFAULT NULL, "created" TEXT DEFAULT '' NOT NULL);
CREATE UNIQUE INDEX `idx_builder_version_command` ON `builder_versions` (
  `owner`,
  `commandId`
);
CREATE TABLE `builder_version_keys` (`id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, "version" TEXT DEFAULT '' NOT NULL, "keys" JSON DEFAULT NULL);
CREATE UNIQUE INDEX `idx_builder_version_keys` ON `builder_version_keys` (`version`);
CREATE TABLE `builder_runs` (`id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, "version" TEXT DEFAULT '' NOT NULL, "owner" TEXT DEFAULT '' NOT NULL, "course" TEXT DEFAULT '' NOT NULL, "title" TEXT DEFAULT '' NOT NULL, "kind" TEXT DEFAULT '' NOT NULL, "activeIndex" NUMERIC DEFAULT 0 NOT NULL, "closed" BOOLEAN DEFAULT FALSE NOT NULL, "created" TEXT DEFAULT '' NOT NULL);
CREATE UNIQUE INDEX `idx_builder_run_version` ON `builder_runs` (`version`);
CREATE TABLE `builder_responses` (`id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, "run" TEXT DEFAULT '' NOT NULL, "student" TEXT DEFAULT '' NOT NULL, "answers" JSON DEFAULT NULL, "submittedActivities" JSON DEFAULT NULL, "startedAt" TEXT DEFAULT '' NOT NULL, "submittedAt" TEXT DEFAULT '' NOT NULL, "revision" NUMERIC DEFAULT 0 NOT NULL, "manual" JSON DEFAULT NULL, "released" JSON DEFAULT NULL, "updated" TEXT DEFAULT '' NOT NULL);
CREATE UNIQUE INDEX `idx_builder_response_student` ON `builder_responses` (
  `run`,
  `student`
);
CREATE TABLE `builder_import_jobs` (`id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, "owner" TEXT DEFAULT '' NOT NULL, "course" TEXT DEFAULT '' NOT NULL, "source" TEXT DEFAULT '' NOT NULL, "commandId" TEXT DEFAULT '' NOT NULL, "lease" TEXT DEFAULT '' NOT NULL, "error" TEXT DEFAULT '' NOT NULL, "documentId" TEXT DEFAULT '' NOT NULL, "status" TEXT DEFAULT '' NOT NULL, "leaseUntil" NUMERIC DEFAULT 0 NOT NULL, "attempts" NUMERIC DEFAULT 0 NOT NULL, "settings" JSON DEFAULT NULL, "report" JSON DEFAULT NULL, "created" TEXT DEFAULT '' NOT NULL, "updated" TEXT DEFAULT '' NOT NULL);
CREATE UNIQUE INDEX `idx_builder_import_command` ON `builder_import_jobs` (
  `owner`,
  `commandId`
);
CREATE UNIQUE INDEX `idx_builder_creation` ON `builder_documents` (
  `owner`,
  `creationKey`
);
CREATE TABLE `ai_provider_codex_auth` (`accountId` TEXT DEFAULT '' NOT NULL, `ciphertext` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `expiresAt` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `lastError` TEXT DEFAULT '' NOT NULL, `lastRefresh` TEXT DEFAULT '' NOT NULL, `owner` TEXT DEFAULT '' NOT NULL, `planType` TEXT DEFAULT '' NOT NULL, `provider` TEXT DEFAULT '' NOT NULL, `status` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL);
CREATE UNIQUE INDEX `idx_ai_codex_auth_provider` ON `ai_provider_codex_auth` (`provider`);
CREATE INDEX `idx_ai_codex_auth_owner` ON `ai_provider_codex_auth` (
  `owner`,
  `created`
);
CREATE TABLE `ai_codex_logins` (`created` TEXT DEFAULT '' NOT NULL, `deviceAuthId` TEXT DEFAULT '' NOT NULL, `expiresAt` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `intervalSeconds` NUMERIC DEFAULT 0 NOT NULL, `isDefault` BOOLEAN DEFAULT FALSE NOT NULL, `models` JSON DEFAULT NULL, `owner` TEXT DEFAULT '' NOT NULL, `providerLabel` TEXT DEFAULT '' NOT NULL, `status` TEXT DEFAULT '' NOT NULL, `updated` TEXT DEFAULT '' NOT NULL, `userCode` TEXT DEFAULT '' NOT NULL, `verificationUrl` TEXT DEFAULT '' NOT NULL);
CREATE INDEX `idx_ai_codex_logins_owner` ON `ai_codex_logins` (
  `owner`,
  `created`
);
CREATE INDEX `idx_ai_eval_assignment` ON `ai_evaluations` (`assignment`);
CREATE UNIQUE INDEX `idx_ai_eval_submission` ON `ai_evaluations` (`submission`) WHERE submission != '';
CREATE TABLE `scheduled_ai_drafts` (`id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, "class" TEXT DEFAULT '' NOT NULL, "activity" TEXT DEFAULT '' NOT NULL, "attempt" TEXT DEFAULT '' NOT NULL, "student" TEXT DEFAULT '' NOT NULL, "status" TEXT DEFAULT '' NOT NULL, "attemptRevision" NUMERIC DEFAULT 0 NOT NULL, "settingsRevision" NUMERIC DEFAULT 0 NOT NULL, "draft" JSON DEFAULT NULL, "error" TEXT DEFAULT '' NOT NULL, "created" TEXT DEFAULT '' NOT NULL, "updated" TEXT DEFAULT '' NOT NULL);
CREATE UNIQUE INDEX `idx_scheduled_ai_draft_attempt` ON `scheduled_ai_drafts` (`attempt`);
CREATE INDEX `idx_scheduled_ai_draft_class` ON `scheduled_ai_drafts` (`class`);
CREATE UNIQUE INDEX `idx_scheduled_assessment_attempt` ON `scheduled_assessments` (`attempt`);
CREATE UNIQUE INDEX `idx_scheduled_position` ON `scheduled_class_activities` (
  `class`,
  `position`
);
CREATE TABLE `support_events` (`created` TEXT DEFAULT '' NOT NULL, `detail` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `idHash` TEXT DEFAULT '' NOT NULL, `ipHash` TEXT DEFAULT '' NOT NULL, `kind` TEXT DEFAULT '' NOT NULL, `ref` TEXT DEFAULT '' NOT NULL, `status` NUMERIC DEFAULT 0 NOT NULL);
CREATE UNIQUE INDEX `idx_password_resets_token` ON `password_resets` (`token`);
CREATE TABLE `support_threads` (`courseIds` JSON DEFAULT NULL, `courseKeys` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `ipHash` TEXT DEFAULT '' NOT NULL, `lastGuestAt` TEXT DEFAULT '' NOT NULL, `lastMessagePreview` TEXT DEFAULT '' NOT NULL, `lastStaffAt` TEXT DEFAULT '' NOT NULL, `matches` JSON DEFAULT NULL, `nimHash` TEXT DEFAULT '' NOT NULL, `ref` TEXT DEFAULT '' NOT NULL, `staffSeen` JSON DEFAULT NULL, `status` TEXT DEFAULT '' NOT NULL, `tokenHash` TEXT DEFAULT '' NOT NULL, `unreadKeys` TEXT DEFAULT '' NOT NULL, `unreadUserIds` JSON DEFAULT NULL, `verifications` JSON DEFAULT NULL, `verifiedBy` TEXT DEFAULT '' NOT NULL);
CREATE UNIQUE INDEX `idx_support_threads_ref` ON `support_threads` (`ref`);
CREATE INDEX `idx_support_threads_tokenHash` ON `support_threads` (`tokenHash`);
CREATE INDEX `idx_support_threads_nimHash_status_created` ON `support_threads` (
  `nimHash`,
  `status`,
  `created`
);
CREATE INDEX `idx_support_threads_status_created_ref` ON `support_threads` (
  `status`,
  `created`,
  `ref`
);
CREATE INDEX `idx_support_threads_status_courseKeys_created` ON `support_threads` (
  `status`,
  `courseKeys`,
  `created`
);
CREATE INDEX `idx_support_threads_status_unreadKeys` ON `support_threads` (
  `status`,
  `unreadKeys`
);
CREATE INDEX `idx_support_threads_ipHash_status_created` ON `support_threads` (
  `ipHash`,
  `status`,
  `created`
);
CREATE TABLE `support_messages` (`body` TEXT DEFAULT '' NOT NULL, `created` TEXT DEFAULT '' NOT NULL, `from` TEXT DEFAULT '' NOT NULL, `id` TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL, `thread` TEXT DEFAULT '' NOT NULL);
CREATE INDEX `idx_support_messages_thread_created` ON `support_messages` (
  `thread`,
  `created`
);
CREATE INDEX `idx_roster_audit_course` ON `roster_audit` (`course`);
CREATE INDEX `idx_roster_audit_created` ON `roster_audit` (`created`);
CREATE INDEX `idx_support_events_ref` ON `support_events` (`ref`);
CREATE INDEX `idx_support_events_id_hash` ON `support_events` (`idHash`);
CREATE INDEX `idx_support_events_created` ON `support_events` (`created`);
