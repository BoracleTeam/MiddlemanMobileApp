package com.sangquangnqs.BoracleApp.database.entity

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.PrimaryKey

/**
 * Entity cho user_profiles table
 * Lưu trữ thông tin profile người dùng cục bộ
 */
@Entity(tableName = "user_profiles")
data class UserProfileEntity(
    @PrimaryKey
    @ColumnInfo(name = "scope")
    val scope: String, // 'current' or 'registered'

    @ColumnInfo(name = "full_name")
    val fullName: String,

    @ColumnInfo(name = "email")
    val email: String,

    @ColumnInfo(name = "phone_number")
    val phoneNumber: String? = null,

    @ColumnInfo(name = "avatar_uri")
    val avatarUri: String? = null,

    @ColumnInfo(name = "gender")
    val gender: String? = null,

    @ColumnInfo(name = "date_of_birth")
    val dateOfBirth: String? = null,

    @ColumnInfo(name = "height")
    val height: Double? = null,

    @ColumnInfo(name = "weight")
    val weight: Double? = null,

    @ColumnInfo(name = "goal")
    val goal: String? = null,

    @ColumnInfo(name = "password_hash")
    val passwordHash: String? = null,

    @ColumnInfo(name = "role")
    val role: String = "user",

    @ColumnInfo(name = "last_sign_in_at")
    val lastSignInAt: Long? = null,

    @ColumnInfo(name = "updated_at")
    val updatedAt: Long = System.currentTimeMillis()
)
