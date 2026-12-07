-- Ciibo one-time database setup.
-- Creates every initial table, platform and application, and seeds the starting data.
-- Run once on a new, empty database (npm run db:setup). Later changes are applied by hand.
-- All DATETIME values are UTC.

SET time_zone = '+00:00';

-- ---------------------------------------------------------------------------
-- Platform tables
-- ---------------------------------------------------------------------------

CREATE TABLE platform_Applications (
  Id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  Name VARCHAR(100) NOT NULL,
  Slug VARCHAR(50) NOT NULL,
  DefaultUrl VARCHAR(255) NOT NULL,
  SecondaryUrl VARCHAR(255) NULL,
  Status ENUM('Disabled', 'Enabled') NOT NULL DEFAULT 'Enabled',
  FolderIdentifier VARCHAR(50) NOT NULL,
  CreatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UpdatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (Id),
  UNIQUE KEY UQ_Applications_Slug (Slug),
  UNIQUE KEY UQ_Applications_DefaultUrl (DefaultUrl),
  CONSTRAINT CK_Applications_Folder CHECK (FolderIdentifier <> 'platform')
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE platform_Tenants (
  Id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  ApplicationId INT UNSIGNED NOT NULL,
  Name VARCHAR(150) NOT NULL,
  Slug VARCHAR(63) NOT NULL,
  LogoKey VARCHAR(255) NULL,
  StateCode CHAR(2) NOT NULL,
  Status ENUM('Disabled', 'Enabled', 'Suspended') NOT NULL DEFAULT 'Enabled',
  PaymentTier ENUM('Free', 'Paid') NOT NULL DEFAULT 'Free',
  MonthlyPaymentCharge DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
  CurrencyCode CHAR(3) NOT NULL DEFAULT 'USD',
  CreatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UpdatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (Id),
  UNIQUE KEY UQ_Tenants_Application_Slug (ApplicationId, Slug),
  UNIQUE KEY UQ_Tenants_Application_Name (ApplicationId, Name),
  UNIQUE KEY UQ_Tenants_Id_Application (Id, ApplicationId),
  CONSTRAINT FK_Tenants_Application FOREIGN KEY (ApplicationId) REFERENCES platform_Applications (Id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE platform_Users (
  Id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  Scope ENUM('Root', 'ApplicationTenant') NOT NULL,
  ApplicationId INT UNSIGNED NULL,
  TenantId INT UNSIGNED NULL,
  EmailAddress VARCHAR(255) NULL,
  PhoneNumber VARCHAR(20) NULL,
  Status ENUM('Invited', 'Active', 'Disabled') NOT NULL DEFAULT 'Invited',
  IsPlatformManaged TINYINT(1) NOT NULL DEFAULT 0,
  FailedLoginCount INT UNSIGNED NOT NULL DEFAULT 0,
  LockedUntil DATETIME(3) NULL,
  InvitationTokenHash CHAR(64) NULL,
  InvitationExpiresAt DATETIME(3) NULL,
  InvitationConsumedAt DATETIME(3) NULL,
  ScopeKey INT UNSIGNED AS (IFNULL(ApplicationId, 0)) STORED,
  CreatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UpdatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (Id),
  UNIQUE KEY UQ_Users_Scope_Email (ScopeKey, EmailAddress),
  UNIQUE KEY UQ_Users_Scope_Phone (ScopeKey, PhoneNumber),
  UNIQUE KEY UQ_Users_InvitationToken (InvitationTokenHash),
  KEY IX_Users_Tenant (TenantId),
  CONSTRAINT FK_Users_Tenant FOREIGN KEY (TenantId, ApplicationId) REFERENCES platform_Tenants (Id, ApplicationId),
  CONSTRAINT CK_Users_Contact CHECK (EmailAddress IS NOT NULL OR PhoneNumber IS NOT NULL),
  CONSTRAINT CK_Users_Scope CHECK (
    (Scope = 'Root' AND ApplicationId IS NULL AND TenantId IS NULL)
    OR (Scope = 'ApplicationTenant' AND ApplicationId IS NOT NULL AND TenantId IS NOT NULL)
  )
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE platform_Roles (
  Id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  ApplicationId INT UNSIGNED NOT NULL,
  Name VARCHAR(50) NOT NULL,
  Rights INT UNSIGNED NOT NULL DEFAULT 0,
  Status ENUM('Disabled', 'Enabled') NOT NULL DEFAULT 'Enabled',
  CreatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UpdatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (Id),
  UNIQUE KEY UQ_Roles_Application_Name (ApplicationId, Name),
  CONSTRAINT FK_Roles_Application FOREIGN KEY (ApplicationId) REFERENCES platform_Applications (Id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE platform_ApplicationRoles (
  Id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  ApplicationId INT UNSIGNED NOT NULL,
  TenantId INT UNSIGNED NOT NULL,
  UserId INT UNSIGNED NOT NULL,
  RoleId INT UNSIGNED NOT NULL,
  CreatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UpdatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (Id),
  UNIQUE KEY UQ_ApplicationRoles (TenantId, UserId, RoleId),
  KEY IX_ApplicationRoles_User (UserId),
  CONSTRAINT FK_ApplicationRoles_User FOREIGN KEY (UserId) REFERENCES platform_Users (Id) ON DELETE CASCADE,
  CONSTRAINT FK_ApplicationRoles_Role FOREIGN KEY (RoleId) REFERENCES platform_Roles (Id) ON DELETE CASCADE,
  CONSTRAINT FK_ApplicationRoles_Tenant FOREIGN KEY (TenantId, ApplicationId) REFERENCES platform_Tenants (Id, ApplicationId)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE platform_Settings (
  Id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  ApplicationId INT UNSIGNED NULL,
  TenantId INT UNSIGNED NULL,
  UserId INT UNSIGNED NULL,
  Name VARCHAR(100) NOT NULL,
  Value TEXT NOT NULL,
  ApplicationKey INT UNSIGNED AS (IFNULL(ApplicationId, 0)) STORED,
  TenantKey INT UNSIGNED AS (IFNULL(TenantId, 0)) STORED,
  UserKey INT UNSIGNED AS (IFNULL(UserId, 0)) STORED,
  CreatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UpdatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (Id),
  UNIQUE KEY UQ_Settings (ApplicationKey, TenantKey, UserKey, Name)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE platform_Sessions (
  Id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  UserId INT UNSIGNED NOT NULL,
  TokenHash CHAR(64) NOT NULL,
  ExpiresAt DATETIME(3) NOT NULL,
  IpAddress VARCHAR(45) NULL,
  UserAgent VARCHAR(500) NULL,
  CreatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UpdatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (Id),
  UNIQUE KEY UQ_Sessions_TokenHash (TokenHash),
  KEY IX_Sessions_User (UserId),
  CONSTRAINT FK_Sessions_User FOREIGN KEY (UserId) REFERENCES platform_Users (Id) ON DELETE CASCADE
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE platform_OneTimeCodes (
  Id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  UserId INT UNSIGNED NOT NULL,
  Channel ENUM('Email', 'Sms') NOT NULL,
  CodeHash CHAR(64) NOT NULL,
  ExpiresAt DATETIME(3) NOT NULL,
  AttemptCount INT UNSIGNED NOT NULL DEFAULT 0,
  ConsumedAt DATETIME(3) NULL,
  CreatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UpdatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (Id),
  KEY IX_OneTimeCodes_User (UserId),
  CONSTRAINT FK_OneTimeCodes_User FOREIGN KEY (UserId) REFERENCES platform_Users (Id) ON DELETE CASCADE
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE platform_Messages (
  Id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  Channel ENUM('Email', 'Sms') NOT NULL,
  Recipient VARCHAR(255) NOT NULL,
  Subject VARCHAR(255) NULL,
  Body TEXT NOT NULL,
  Status ENUM('Queued', 'Sent', 'Failed') NOT NULL DEFAULT 'Queued',
  Attempts INT UNSIGNED NOT NULL DEFAULT 0,
  CreatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UpdatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  SentAt DATETIME(3) NULL,
  PRIMARY KEY (Id),
  KEY IX_Messages_Status (Status)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE platform_AuditLog (
  Id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  UserId INT UNSIGNED NULL,
  ApplicationId INT UNSIGNED NULL,
  TenantId INT UNSIGNED NULL,
  Action VARCHAR(50) NOT NULL,
  EntityName VARCHAR(50) NOT NULL,
  EntityId VARCHAR(50) NULL,
  CreatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UpdatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (Id),
  KEY IX_AuditLog_CreatedAt (CreatedAt)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

-- ---------------------------------------------------------------------------
-- Crewline tables
-- ---------------------------------------------------------------------------

CREATE TABLE crewline_Members (
  Id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  TenantId INT UNSIGNED NOT NULL,
  UserId INT UNSIGNED NULL,
  FirstName VARCHAR(100) NOT NULL,
  LastName VARCHAR(100) NOT NULL,
  PhoneNumber VARCHAR(20) NULL,
  Classification VARCHAR(100) NULL,
  PayType ENUM('Hourly', 'Daily', 'Weekly') NOT NULL DEFAULT 'Hourly',
  Rate DECIMAL(10, 2) NULL,
  Street VARCHAR(200) NULL,
  City VARCHAR(100) NULL,
  State CHAR(2) NULL,
  Zip VARCHAR(10) NULL,
  Status TINYINT(1) NOT NULL DEFAULT 1,
  CreatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UpdatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (Id),
  UNIQUE KEY UQ_Members_Tenant_User (TenantId, UserId),
  KEY IX_Members_Tenant (TenantId)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE crewline_Projects (
  Id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  TenantId INT UNSIGNED NOT NULL,
  Name VARCHAR(150) NOT NULL,
  Status ENUM('Pending', 'InProgress', 'Completed') NOT NULL DEFAULT 'Pending',
  TotalAmount DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  AmountPaid DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  SiteLatitude DECIMAL(9, 6) NULL,
  SiteLongitude DECIMAL(9, 6) NULL,
  SiteRadiusMeters INT UNSIGNED NULL,
  CreatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UpdatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (Id),
  UNIQUE KEY UQ_Projects_Tenant_Name (TenantId, Name)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE crewline_Activities (
  Id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  TenantId INT UNSIGNED NOT NULL,
  ForemanMemberId INT UNSIGNED NOT NULL,
  ProjectId INT UNSIGNED NOT NULL,
  ActivityType ENUM('StartOfDay', 'EndOfDay') NOT NULL,
  ActivityWhen DATETIME(3) NOT NULL,
  LocalDate DATE NOT NULL,
  StartActivityId INT UNSIGNED NULL,
  Latitude DECIMAL(9, 6) NULL,
  Longitude DECIMAL(9, 6) NULL,
  LocationAccuracy DECIMAL(10, 2) NULL,
  OutsideSite TINYINT(1) NOT NULL DEFAULT 0,
  PhotoKey VARCHAR(255) NULL,
  ThumbnailKey VARCHAR(255) NULL,
  Notes TEXT NULL,
  CreatedByUserId INT UNSIGNED NOT NULL,
  CreatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UpdatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (Id),
  UNIQUE KEY UQ_Activities_StartActivity (StartActivityId),
  KEY IX_Activities_Foreman_When (ForemanMemberId, ActivityWhen),
  KEY IX_Activities_Tenant_Date (TenantId, LocalDate),
  CONSTRAINT FK_Activities_Start FOREIGN KEY (StartActivityId) REFERENCES crewline_Activities (Id) ON DELETE CASCADE,
  CONSTRAINT FK_Activities_Foreman FOREIGN KEY (ForemanMemberId) REFERENCES crewline_Members (Id),
  CONSTRAINT FK_Activities_Project FOREIGN KEY (ProjectId) REFERENCES crewline_Projects (Id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE crewline_ActivityMembers (
  Id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  ActivityId INT UNSIGNED NOT NULL,
  MemberId INT UNSIGNED NOT NULL,
  TimeIn DATETIME(3) NOT NULL,
  TimeOut DATETIME(3) NULL,
  PayTypeSnapshot ENUM('Hourly', 'Daily', 'Weekly') NOT NULL,
  RateSnapshot DECIMAL(10, 2) NULL,
  ClassificationSnapshot VARCHAR(100) NULL,
  CreatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UpdatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (Id),
  UNIQUE KEY UQ_ActivityMembers (ActivityId, MemberId),
  KEY IX_ActivityMembers_Member (MemberId),
  CONSTRAINT FK_ActivityMembers_Activity FOREIGN KEY (ActivityId) REFERENCES crewline_Activities (Id) ON DELETE CASCADE,
  CONSTRAINT FK_ActivityMembers_Member FOREIGN KEY (MemberId) REFERENCES crewline_Members (Id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE crewline_PayPeriods (
  Id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  TenantId INT UNSIGNED NOT NULL,
  StartDate DATE NOT NULL,
  EndDate DATE NOT NULL,
  Status ENUM('Open', 'Locked') NOT NULL DEFAULT 'Open',
  LockedAt DATETIME(3) NULL,
  LockedByUserId INT UNSIGNED NULL,
  CreatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UpdatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (Id),
  UNIQUE KEY UQ_PayPeriods_Tenant_Start (TenantId, StartDate)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE crewline_Adjustments (
  Id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  TenantId INT UNSIGNED NOT NULL,
  PayPeriodId INT UNSIGNED NOT NULL,
  MemberId INT UNSIGNED NOT NULL,
  Hours DECIMAL(8, 2) NOT NULL DEFAULT 0.00,
  Amount DECIMAL(10, 2) NOT NULL,
  Reason VARCHAR(1000) NOT NULL,
  CreatedByUserId INT UNSIGNED NOT NULL,
  CreatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UpdatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (Id),
  KEY IX_Adjustments_Period (PayPeriodId),
  CONSTRAINT FK_Adjustments_Period FOREIGN KEY (PayPeriodId) REFERENCES crewline_PayPeriods (Id),
  CONSTRAINT FK_Adjustments_Member FOREIGN KEY (MemberId) REFERENCES crewline_Members (Id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE crewline_OvertimeRules (
  Id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  StateCode CHAR(2) NOT NULL,
  DailyOvertimeHours DECIMAL(5, 2) NULL,
  DailyDoubleTimeHours DECIMAL(5, 2) NULL,
  WeeklyOvertimeHours DECIMAL(5, 2) NOT NULL DEFAULT 40.00,
  OvertimeMultiplier DECIMAL(4, 2) NOT NULL DEFAULT 1.50,
  DoubleTimeMultiplier DECIMAL(4, 2) NOT NULL DEFAULT 2.00,
  CreatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UpdatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (Id),
  UNIQUE KEY UQ_OvertimeRules_State (StateCode)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE crewline_AuditLog (
  Id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  TenantId INT UNSIGNED NOT NULL,
  UserId INT UNSIGNED NULL,
  Action VARCHAR(50) NOT NULL,
  EntityName VARCHAR(50) NOT NULL,
  EntityId VARCHAR(50) NULL,
  Details JSON NULL,
  CreatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UpdatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (Id),
  KEY IX_CrewlineAuditLog_Tenant_CreatedAt (TenantId, CreatedAt)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

-- ---------------------------------------------------------------------------
-- Seed data
-- ---------------------------------------------------------------------------

INSERT INTO platform_Applications (Id, Name, Slug, DefaultUrl, SecondaryUrl, Status, FolderIdentifier)
VALUES (1, 'Crewline', 'crewline', 'crewline.ciibo.com', 'crewline.tech', 'Enabled', 'crewline');

-- Rights: 1 Owner, 2 ManageUsers (platform); 4 Foreman, 8 ViewCosts, 16 ManageProjects (Crewline).
INSERT INTO platform_Roles (ApplicationId, Name, Rights) VALUES
  (1, 'Owner', 1),
  (1, 'ManageUsers', 2),
  (1, 'Manager', 26),
  (1, 'Foreman', 4);

INSERT INTO platform_Tenants (Id, ApplicationId, Name, Slug, StateCode, Status)
VALUES (1, 1, 'Ciibo Contracting', 'ciibo-contracting', 'TX', 'Enabled');

INSERT INTO platform_Settings (ApplicationId, TenantId, UserId, Name, Value) VALUES
  (1, NULL, NULL, 'Timezone', 'America/Chicago'),
  (1, NULL, NULL, 'NotesMaxLength', '4000'),
  (1, NULL, NULL, 'SiteRadiusDefaultMeters', '150'),
  (1, 1, NULL, 'Timezone', 'America/Chicago');

-- One row per supported state. States without a daily rule use the weekly threshold only.
INSERT INTO crewline_OvertimeRules (StateCode, DailyOvertimeHours, DailyDoubleTimeHours, WeeklyOvertimeHours, OvertimeMultiplier, DoubleTimeMultiplier) VALUES
  ('AL', NULL, NULL, 40, 1.5, 2.0), ('AK', 8, NULL, 40, 1.5, 2.0), ('AZ', NULL, NULL, 40, 1.5, 2.0),
  ('AR', NULL, NULL, 40, 1.5, 2.0), ('CA', 8, 12, 40, 1.5, 2.0), ('CO', 12, NULL, 40, 1.5, 2.0),
  ('CT', NULL, NULL, 40, 1.5, 2.0), ('DE', NULL, NULL, 40, 1.5, 2.0), ('DC', NULL, NULL, 40, 1.5, 2.0),
  ('FL', NULL, NULL, 40, 1.5, 2.0), ('GA', NULL, NULL, 40, 1.5, 2.0), ('HI', NULL, NULL, 40, 1.5, 2.0),
  ('ID', NULL, NULL, 40, 1.5, 2.0), ('IL', NULL, NULL, 40, 1.5, 2.0), ('IN', NULL, NULL, 40, 1.5, 2.0),
  ('IA', NULL, NULL, 40, 1.5, 2.0), ('KS', NULL, NULL, 40, 1.5, 2.0), ('KY', NULL, NULL, 40, 1.5, 2.0),
  ('LA', NULL, NULL, 40, 1.5, 2.0), ('ME', NULL, NULL, 40, 1.5, 2.0), ('MD', NULL, NULL, 40, 1.5, 2.0),
  ('MA', NULL, NULL, 40, 1.5, 2.0), ('MI', NULL, NULL, 40, 1.5, 2.0), ('MN', NULL, NULL, 40, 1.5, 2.0),
  ('MS', NULL, NULL, 40, 1.5, 2.0), ('MO', NULL, NULL, 40, 1.5, 2.0), ('MT', NULL, NULL, 40, 1.5, 2.0),
  ('NE', NULL, NULL, 40, 1.5, 2.0), ('NV', NULL, NULL, 40, 1.5, 2.0), ('NH', NULL, NULL, 40, 1.5, 2.0),
  ('NJ', NULL, NULL, 40, 1.5, 2.0), ('NM', NULL, NULL, 40, 1.5, 2.0), ('NY', NULL, NULL, 40, 1.5, 2.0),
  ('NC', NULL, NULL, 40, 1.5, 2.0), ('ND', NULL, NULL, 40, 1.5, 2.0), ('OH', NULL, NULL, 40, 1.5, 2.0),
  ('OK', NULL, NULL, 40, 1.5, 2.0), ('OR', NULL, NULL, 40, 1.5, 2.0), ('PA', NULL, NULL, 40, 1.5, 2.0),
  ('RI', NULL, NULL, 40, 1.5, 2.0), ('SC', NULL, NULL, 40, 1.5, 2.0), ('SD', NULL, NULL, 40, 1.5, 2.0),
  ('TN', NULL, NULL, 40, 1.5, 2.0), ('TX', NULL, NULL, 40, 1.5, 2.0), ('UT', NULL, NULL, 40, 1.5, 2.0),
  ('VT', NULL, NULL, 40, 1.5, 2.0), ('VA', NULL, NULL, 40, 1.5, 2.0), ('WA', NULL, NULL, 40, 1.5, 2.0),
  ('WV', NULL, NULL, 40, 1.5, 2.0), ('WI', NULL, NULL, 40, 1.5, 2.0), ('WY', NULL, NULL, 40, 1.5, 2.0);
