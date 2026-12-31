IF OBJECT_ID(N'[__EFMigrationsHistory]') IS NULL
BEGIN
    CREATE TABLE [__EFMigrationsHistory] (
        [MigrationId] nvarchar(150) NOT NULL,
        [ProductVersion] nvarchar(32) NOT NULL,
        CONSTRAINT [PK___EFMigrationsHistory] PRIMARY KEY ([MigrationId])
    );
END;
GO

BEGIN TRANSACTION;
IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261230065804_Initial'
)
BEGIN
    CREATE TABLE [Orders] (
        [Id] int NOT NULL IDENTITY(10001, 1),
        [TrackingToken] varchar(32) NOT NULL,
        [CustomerName] nvarchar(100) NOT NULL,
        [Phone] varchar(15) NOT NULL,
        [Items] nvarchar(1000) NOT NULL,
        [Amount] decimal(10,2) NOT NULL,
        [Status] varchar(20) NOT NULL,
        [CourierName] nvarchar(100) NULL,
        [CourierTrackingNumber] nvarchar(100) NULL,
        [ExpectedDelivery] date NULL,
        [CreatedAt] datetimeoffset NOT NULL,
        [UpdatedAt] datetimeoffset NOT NULL,
        CONSTRAINT [PK_Orders] PRIMARY KEY ([Id])
    );
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261230065804_Initial'
)
BEGIN
    CREATE TABLE [OrderStatusHistory] (
        [Id] int NOT NULL IDENTITY,
        [OrderId] int NOT NULL,
        [Status] varchar(20) NOT NULL,
        [Note] nvarchar(300) NULL,
        [ChangedAt] datetimeoffset NOT NULL,
        CONSTRAINT [PK_OrderStatusHistory] PRIMARY KEY ([Id]),
        CONSTRAINT [FK_OrderStatusHistory_Orders_OrderId] FOREIGN KEY ([OrderId]) REFERENCES [Orders] ([Id]) ON DELETE CASCADE
    );
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261230065804_Initial'
)
BEGIN
    CREATE INDEX [IX_Orders_Phone] ON [Orders] ([Phone]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261230065804_Initial'
)
BEGIN
    CREATE INDEX [IX_Orders_Status] ON [Orders] ([Status]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261230065804_Initial'
)
BEGIN
    CREATE UNIQUE INDEX [IX_Orders_TrackingToken] ON [Orders] ([TrackingToken]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261230065804_Initial'
)
BEGIN
    CREATE INDEX [IX_OrderStatusHistory_OrderId] ON [OrderStatusHistory] ([OrderId]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261230065804_Initial'
)
BEGIN
    INSERT INTO [__EFMigrationsHistory] ([MigrationId], [ProductVersion])
    VALUES (N'20261230065804_Initial', N'10.0.16');
END;

COMMIT;
GO

BEGIN TRANSACTION;
IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261230073459_BoutiqueStatuses'
)
BEGIN
    UPDATE [Orders] SET [Status] = CASE [Status]
        WHEN 'Placed' THEN 'Received'
        WHEN 'Returned' THEN 'Alteration'
        ELSE 'Ready' END
    WHERE [Status] IN ('Placed', 'Packed', 'Shipped', 'OutForDelivery', 'Returned');
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261230073459_BoutiqueStatuses'
)
BEGIN
    UPDATE [OrderStatusHistory] SET [Status] = CASE [Status]
        WHEN 'Placed' THEN 'Received'
        WHEN 'Returned' THEN 'Alteration'
        ELSE 'Ready' END
    WHERE [Status] IN ('Placed', 'Packed', 'Shipped', 'OutForDelivery', 'Returned');
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261230073459_BoutiqueStatuses'
)
BEGIN
    INSERT INTO [__EFMigrationsHistory] ([MigrationId], [ProductVersion])
    VALUES (N'20261230073459_BoutiqueStatuses', N'10.0.16');
END;

COMMIT;
GO

BEGIN TRANSACTION;
IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261230084429_BoutiqueFeatures'
)
BEGIN
    ALTER TABLE [Orders] ADD [AssignedTo] nvarchar(100) NULL;
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261230084429_BoutiqueFeatures'
)
BEGIN
    ALTER TABLE [Orders] ADD [IsUrgent] bit NOT NULL DEFAULT CAST(0 AS bit);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261230084429_BoutiqueFeatures'
)
BEGIN
    ALTER TABLE [Orders] ADD [PrivateNote] nvarchar(1000) NULL;
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261230084429_BoutiqueFeatures'
)
BEGIN
    ALTER TABLE [Orders] ADD [TrialDate] date NULL;
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261230084429_BoutiqueFeatures'
)
BEGIN
    CREATE TABLE [Measurements] (
        [Id] int NOT NULL IDENTITY,
        [Phone] varchar(15) NOT NULL,
        [PersonName] nvarchar(100) NOT NULL,
        [Garment] varchar(20) NOT NULL,
        [Values] nvarchar(4000) NOT NULL,
        [Note] nvarchar(500) NULL,
        [UpdatedAt] datetimeoffset NOT NULL,
        CONSTRAINT [PK_Measurements] PRIMARY KEY ([Id])
    );
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261230084429_BoutiqueFeatures'
)
BEGIN
    CREATE TABLE [Payments] (
        [Id] int NOT NULL IDENTITY,
        [OrderId] int NOT NULL,
        [Amount] decimal(10,2) NOT NULL,
        [Method] varchar(20) NOT NULL,
        [PaidAt] datetimeoffset NOT NULL,
        CONSTRAINT [PK_Payments] PRIMARY KEY ([Id]),
        CONSTRAINT [FK_Payments_Orders_OrderId] FOREIGN KEY ([OrderId]) REFERENCES [Orders] ([Id]) ON DELETE CASCADE
    );
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261230084429_BoutiqueFeatures'
)
BEGIN
    CREATE UNIQUE INDEX [IX_Measurements_Phone_PersonName_Garment] ON [Measurements] ([Phone], [PersonName], [Garment]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261230084429_BoutiqueFeatures'
)
BEGIN
    CREATE INDEX [IX_Payments_OrderId] ON [Payments] ([OrderId]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261230084429_BoutiqueFeatures'
)
BEGIN
    CREATE INDEX [IX_Payments_PaidAt] ON [Payments] ([PaidAt]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261230084429_BoutiqueFeatures'
)
BEGIN
    INSERT INTO [__EFMigrationsHistory] ([MigrationId], [ProductVersion])
    VALUES (N'20261230084429_BoutiqueFeatures', N'10.0.16');
END;

COMMIT;
GO

BEGIN TRANSACTION;
IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261230093539_WhatsAppMessages'
)
BEGIN
    ALTER TABLE [Orders] ADD [WhatsAppUpdates] bit NOT NULL DEFAULT CAST(0 AS bit);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261230093539_WhatsAppMessages'
)
BEGIN
    CREATE TABLE [ShopSettings] (
        [Id] int NOT NULL,
        [WhatsAppOn] bit NOT NULL,
        CONSTRAINT [PK_ShopSettings] PRIMARY KEY ([Id])
    );
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261230093539_WhatsAppMessages'
)
BEGIN
    CREATE TABLE [WhatsAppMessages] (
        [Id] int NOT NULL IDENTITY,
        [OrderId] int NOT NULL,
        [Status] varchar(20) NOT NULL,
        [State] varchar(20) NOT NULL,
        [Problem] nvarchar(300) NULL,
        [Attempts] int NOT NULL,
        [SendAt] datetimeoffset NOT NULL,
        [CreatedAt] datetimeoffset NOT NULL,
        [UpdatedAt] datetimeoffset NOT NULL,
        [ProviderId] varchar(200) NULL,
        CONSTRAINT [PK_WhatsAppMessages] PRIMARY KEY ([Id]),
        CONSTRAINT [FK_WhatsAppMessages_Orders_OrderId] FOREIGN KEY ([OrderId]) REFERENCES [Orders] ([Id]) ON DELETE CASCADE
    );
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261230093539_WhatsAppMessages'
)
BEGIN
    CREATE INDEX [IX_WhatsAppMessages_OrderId] ON [WhatsAppMessages] ([OrderId]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261230093539_WhatsAppMessages'
)
BEGIN
    CREATE INDEX [IX_WhatsAppMessages_ProviderId] ON [WhatsAppMessages] ([ProviderId]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261230093539_WhatsAppMessages'
)
BEGIN
    CREATE INDEX [IX_WhatsAppMessages_State_SendAt] ON [WhatsAppMessages] ([State], [SendAt]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261230093539_WhatsAppMessages'
)
BEGIN
    INSERT INTO [__EFMigrationsHistory] ([MigrationId], [ProductVersion])
    VALUES (N'20261230093539_WhatsAppMessages', N'10.0.16');
END;

COMMIT;
GO

BEGIN TRANSACTION;
IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261230100902_SpeedAndSafety'
)
BEGIN
    DROP INDEX [IX_Payments_OrderId] ON [Payments];
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261230100902_SpeedAndSafety'
)
BEGIN
    DROP INDEX [IX_Payments_PaidAt] ON [Payments];
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261230100902_SpeedAndSafety'
)
BEGIN
    DROP INDEX [IX_Orders_Status] ON [Orders];
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261230100902_SpeedAndSafety'
)
BEGIN
    ALTER TABLE [Orders] ADD [Edits] int NOT NULL DEFAULT 0;
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261230100902_SpeedAndSafety'
)
BEGIN
    ALTER TABLE [Orders] ADD [RequestId] uniqueidentifier NULL;
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261230100902_SpeedAndSafety'
)
BEGIN
    ALTER TABLE [Orders] ADD [Version] rowversion NOT NULL;
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261230100902_SpeedAndSafety'
)
BEGIN
    CREATE INDEX [IX_Payments_OrderId] ON [Payments] ([OrderId]) INCLUDE ([Amount]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261230100902_SpeedAndSafety'
)
BEGIN
    CREATE INDEX [IX_Payments_PaidAt] ON [Payments] ([PaidAt]) INCLUDE ([Method], [Amount]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261230100902_SpeedAndSafety'
)
BEGIN
    EXEC(N'CREATE INDEX [IX_Orders_AssignedTo] ON [Orders] ([AssignedTo]) WHERE [AssignedTo] IS NOT NULL');
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261230100902_SpeedAndSafety'
)
BEGIN
    CREATE INDEX [IX_Orders_CreatedAt] ON [Orders] ([CreatedAt]) INCLUDE ([Status], [Amount]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261230100902_SpeedAndSafety'
)
BEGIN
    CREATE INDEX [IX_Orders_CustomerName] ON [Orders] ([CustomerName]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261230100902_SpeedAndSafety'
)
BEGIN
    EXEC(N'CREATE UNIQUE INDEX [IX_Orders_RequestId] ON [Orders] ([RequestId]) WHERE [RequestId] IS NOT NULL');
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261230100902_SpeedAndSafety'
)
BEGIN
    CREATE INDEX [IX_Orders_Status_ExpectedDelivery] ON [Orders] ([Status], [ExpectedDelivery]) INCLUDE ([Amount], [AssignedTo]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261230100902_SpeedAndSafety'
)
BEGIN
    INSERT INTO [__EFMigrationsHistory] ([MigrationId], [ProductVersion])
    VALUES (N'20261230100902_SpeedAndSafety', N'10.0.16');
END;

COMMIT;
GO

