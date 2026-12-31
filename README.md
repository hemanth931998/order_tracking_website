# Cloth store order tracking

Customers see their order status online. The shop updates orders from an admin page.

| Page | Who | What |
| --- | --- | --- |
| `/` | Customer | Enter order number and phone number to see the status |
| `/t/<code>` | Customer | Private link you send on WhatsApp. Opens the status directly |
| `/admin` | Shop | Open orders by stage and ready date, with a button for the next step |
| `/admin/closed` | Shop | Collected, delivered and cancelled orders |
| `/admin/orders/new` | Shop | Add an order, with advance, tailor, trial date and private note |
| `/admin/orders/<number>` | Shop | Change an order, record payments, send the WhatsApp message |
| `/admin/orders/<number>/slip` | Shop | Print the customer receipt and the tailor slip |
| `/admin/customers` | Shop | Everyone who ordered, with their measurements and past orders |
| `/admin/reports` | Shop | Money received, unpaid orders, work per tailor, Excel download |
| `/admin/whatsapp` | Shop | Switch automatic WhatsApp messages on or off, and see failed ones |

## Folders

- `api`: .NET API. `Data.cs` has the tables, `OrderEndpoints.cs` the order logic,
  `ShopEndpoints.cs` payments, customers, measurements and reports,
  `WhatsApp.cs` automatic messages, `Auth.cs` the shop login.
- `web`: Angular site. One file per page in `web/src/app`.
- `database/schema.sql`: the SQL tables, to read. The API creates them itself when it starts.
- `database/backup.ps1` and `database/restore.ps1`: save the live orders to a file, and put them into a new site.
- `infra`: the same hosting setup for Terraform.
- `azure`: hosting setup (`main.bicep`), your settings (`settings.bicepparam`) and the deploy script.

## Run it on your computer

You need the .NET 10 SDK, Node 22 and SQL Server LocalDB. In the project folder, run:

```powershell
powershell -ExecutionPolicy Bypass -File .\start.ps1
```

It starts the API and the website together. Press Ctrl+C to stop both.

Open http://localhost:4200/admin. The local username and password are in `api/appsettings.Development.json`.
That file is never published. If you copy the project without it, create it with this content:

```json
{
  "ConnectionStrings": {
    "Default": "Server=(localdb)\\MSSQLLocalDB;Database=ClothStoreOrders;Trusted_Connection=True;TrustServerCertificate=True"
  },
  "Admin": { "Username": "admin", "Password": "at-least-12-characters" }
}
```

## Put it on Azure

This creates a Linux App Service (B1) and an Azure SQL database (Basic). Both cost money every month until you
delete them. Check the price for your region in the [Azure calculator](https://azure.microsoft.com/pricing/calculator/).

1. Write your shop name, phone and country code in `azure/settings.bicepparam`.
2. Sign in:

   ```powershell
   az login
   ```

3. Create everything and upload the site. Choose your own unique name. It becomes `https://<name>.azurewebsites.net`.
   The script asks you to choose the shop password and the database password. Save both in a password manager.

   ```powershell
   powershell -ExecutionPolicy Bypass -File azure\deploy.ps1 -AppName my-cloth-store
   ```

After you change code, upload it again without touching the settings:

```powershell
powershell -ExecutionPolicy Bypass -File azure\deploy.ps1 -AppName my-cloth-store -CodeOnly
```

To change the shop password, run the script without `-CodeOnly`, or edit `Admin__Password` in the Azure portal
(App Service > Environment variables). Everyone who is logged in is signed out.

## Back up the orders

This saves the live database in one `.bacpac` file in the `backups` folder, then restores it into a temporary local
database to prove that it works. It asks for the database password.

```powershell
powershell -ExecutionPolicy Bypass -File database\backup.ps1 -AppName my-cloth-store
```

The file has customer names and phone numbers. `.gitignore` keeps it out of GitHub. Keep two copies in private places.

## Set it up in another Azure account with Terraform

`infra` creates the same things as `azure/main.bicep`: the website, the SQL server and database, the lock and the email
warnings. Use one of them for a site, not both. Do these steps in a short folder such as `C:\shop`, because Terraform
fails on Windows when the folder path is very long.

1. Make a backup of the old site first (see above).
2. The name in `infra/shop.auto.tfvars` must be free in all of Azure. While the old site exists, choose another one.
   A new name also changes the address, so links that customers already have stop working.
3. Sign in to the new account and create everything. Terraform shows its plan, and asks for the subscription number and the two passwords.

   ```powershell
   az login
   ```

   ```powershell
   terraform -chdir=infra init
   ```

   ```powershell
   terraform -chdir=infra apply
   ```

4. Put the orders back, before uploading the code:

   ```powershell
   powershell -ExecutionPolicy Bypass -File database\restore.ps1 -AppName my-new-name -File backups\orders-DATE.bacpac
   ```

5. Upload the code:

   ```powershell
   powershell -ExecutionPolicy Bypass -File azure\deploy.ps1 -AppName my-new-name -CodeOnly
   ```

Terraform writes `infra/terraform.tfstate`. It has the passwords in it, so never share it. Keep it, because Terraform needs it for later changes.

## Free or paid website plan

The free plan (F1) sleeps when nobody uses the site, allows 60 minutes of processor time a day, and has no guarantee.
The paid plan (B1) is always on. The database costs the same on both. To change it:

```powershell
powershell -ExecutionPolicy Bypass -File azure\plan.ps1 -AppName my-cloth-store -Plan Paid
```

Use `-Plan Free` to go back. To see today's use, open the App Service in the Azure portal and choose **Quotas**.

## Protect the live site

Run this once, after uploading. It switches on error logs and a health check, sends an email when the site is down, shows
errors or the database is nearly full, and locks the database against deletion. The warnings cost a little each month.

```powershell
powershell -ExecutionPolicy Bypass -File azure\protect.ps1 -AppName my-cloth-store -AlertEmail you@example.com
```

To see the site's errors, run `az webapp log tail --resource-group <name>-rg --name <name>`.

**Get lost orders back.** Azure keeps 7 days of backups. In the Azure portal open the database `ClothStoreOrders`, choose
**Restore**, pick a time and a new name such as `ClothStoreOrders2`. Then put the new name into the connection string
`Default` (App Service > Environment variables > Connection strings). Try this once before you need it.
For an older copy, use **Reports > Download** each week and keep the file.

To remove everything, first remove the lock `keep-orders` on the database, then delete the resource group `<name>-rg`. This also deletes the database with all orders.

## Automatic WhatsApp messages

One minute after an order changes to "Ready for pickup", the customer gets a WhatsApp message, if they agreed to it
(tick box on the order). It is off until you do these steps. Meta charges for each message.

1. In [Meta for Developers](https://developers.facebook.com/apps), create an app with WhatsApp and add your phone number
   and a payment method.
2. In WhatsApp Manager, create a message template and wait until Meta approves it:
   - Name `order_ready`, category **Utility**, language **English** (`en`)
   - Body: `Hello {{1}}, your order {{2}} at S & S Fashions is ready for pickup. Balance to pay: ₹{{3}}. Please collect it during shop hours.`
   - Button: visit website, text `Track order`, type dynamic, URL `https://<name>.azurewebsites.net/t/{{1}}`
3. Put the phone number ID, a permanent access token and the app secret into the site. The script asks for them, so they
   are never in the code:

   ```powershell
   powershell -ExecutionPolicy Bypass -File azure\whatsapp.ps1 -AppName my-cloth-store
   ```

4. Enter the callback URL and verify token that the script shows in Meta, and subscribe to `messages`. This brings the
   "Delivered" and "Read" reports.
5. Switch it on in the shop page: Reports > WhatsApp messages.

To send for another status too, get a template with the same three values and button approved, and add it in the Azure
settings, for example `WhatsApp__Templates__Received` = `order_received`.

Running `deploy.ps1` without `-CodeOnly` removes these keys. Run `whatsapp.ps1` again after that.

## Change the measurement boxes

Edit the `MEASURES` list in `web/src/app/measurements.ts`. Measurements that are already saved stay as they are.

## Change the tables later

Edit `api/Data.cs`, then:

```powershell
dotnet tool restore
```

```powershell
dotnet ef migrations add DescribeYourChange --project api
```

The new migration is applied the next time the API starts.
