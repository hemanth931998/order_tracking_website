terraform {
  required_version = ">= 1.9"
  required_providers {
    azurerm = {
      source  = "hashicorp/azurerm"
      version = "~> 4.50"
    }
  }
}

provider "azurerm" {
  features {}
  subscription_id = var.subscription_id

  # Switch on only the services that this project uses. This is free.
  resource_provider_registrations = "none"
  resource_providers_to_register  = ["Microsoft.Web", "Microsoft.Sql", "Microsoft.Insights"]
}
