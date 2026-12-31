variable "subscription_id" {
  description = "The Azure subscription to use. See it with: az account show --query id -o tsv"
  type        = string
}

variable "app_name" {
  description = "Name of the website: https://<app_name>.azurewebsites.net. Must be unique in all of Azure."
  type        = string
  validation {
    condition     = can(regex("^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$", var.app_name))
    error_message = "Use 3 to 40 small letters, numbers and hyphens."
  }
}

variable "location" {
  type    = string
  default = "centralindia"
}

variable "plan_sku" {
  description = "F1 is free, sleeps when nobody uses it and has daily limits. B1 costs money and is always on."
  type        = string
  default     = "F1"
}

variable "alert_email" {
  description = "Gets an email when the site has errors or the database is nearly full. Empty means no emails."
  type        = string
  default     = ""
}

variable "lock_database" {
  description = "Stops the database from being deleted by mistake. Set it to false before terraform destroy."
  type        = bool
  default     = true
}

# Your shop's details. The customer sees them.
variable "store" {
  type = object({
    name         = string
    phone        = string
    country_code = string
    address      = string
    hours        = string
    map_url      = string
  })
}

variable "shop_username" {
  type    = string
  default = "admin"
}

# Terraform asks for the two passwords. Never write them in a file.
variable "shop_password" {
  description = "Password for the shop login: 12 or more characters"
  type        = string
  sensitive   = true
  validation {
    condition     = length(var.shop_password) >= 12
    error_message = "Use at least 12 characters."
  }
}

variable "sql_username" {
  type    = string
  default = "storeadmin"
}

variable "sql_password" {
  description = "Password for the database: 12 or more characters, with small letters, capital letters and numbers, without ; ' \" = { } or spaces"
  type        = string
  sensitive   = true
  validation {
    condition = (
      length(var.sql_password) >= 12 && can(regex("[a-z]", var.sql_password)) && can(regex("[A-Z]", var.sql_password)) &&
      can(regex("[0-9]", var.sql_password)) && !can(regex("[;'\"=\\s{}]", var.sql_password))
    )
    error_message = "Use 12 or more characters with small letters, capital letters and numbers, without ; ' \" = { } or spaces."
  }
}
