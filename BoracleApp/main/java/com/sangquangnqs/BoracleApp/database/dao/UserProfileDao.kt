package com.sangquangnqs.BoracleApp.database.dao

import androidx.room.*
import com.sangquangnqs.BoracleApp.database.entity.UserProfileEntity

/**
 * Data Access Object cho UserProfile operations
 */
@Dao
interface UserProfileDao {

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insert(profile: UserProfileEntity): Long

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    fun insertSync(profile: UserProfileEntity): Long

    @Update
    suspend fun update(profile: UserProfileEntity)

    @Query("SELECT * FROM user_profiles WHERE scope = :scope")
    suspend fun getByScope(scope: String): UserProfileEntity?

    @Query("SELECT * FROM user_profiles WHERE scope = :scope")
    fun getByScopeSync(scope: String): UserProfileEntity?

    @Query("DELETE FROM user_profiles WHERE scope = :scope")
    suspend fun delete(scope: String): Int

    @Query("DELETE FROM user_profiles")
    suspend fun deleteAll()
}
