import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  ScrollView,
  Pressable,
  ActivityIndicator,
  Alert,
  LayoutChangeEvent,
  Platform,
  Modal,
  FlatList,
  KeyboardAvoidingView,
  StatusBar,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Picker } from '@react-native-picker/picker';
import { MaterialIcons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useFocusEffect } from '@react-navigation/native';
import { Image } from 'expo-image';
import * as ImageManipulator from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import {
  canUploadAvatarToCloudinary,
  uploadAvatarToCloudinary,
  validateAvatarFileOrThrow,
} from '@/services/avatarUploadService';
import { getCurrentUserProfile, setCurrentUserProfile } from '@/shared/storage/UserProfileStore';
import { useProfileTheme } from '@/components/profile/useProfileTheme';
import { useAppPreferences } from '@/shared/preferences/AppPreferencesContext';
import { FormValidator, useFormValidation } from '@/shared/validation/formValidation';
import { toast } from '@/components/ui/ToastNotification';
import { useSyncHub } from '@/shared/context/SyncHubContext';

const MAX_AVATAR_SIZE_BYTES = 5 * 1024 * 1024;

type SelectorKind = 'gender' | 'height' | 'weight' | 'goal' | null;

type OptionItem = {
	value: string;
	labelVi: string;
	labelEn: string;
};

function formatDateLabel(date: Date | null, language: 'vi' | 'en') {
	if (!date) return language === 'vi' ? 'Chọn ngày sinh' : 'Select date of birth';
	return date.toLocaleDateString(language === 'vi' ? 'vi-VN' : 'en-US', {
		day: '2-digit',
		month: '2-digit',
		year: 'numeric',
	});
}

export default function EditProfileScreen() {
	const router = useRouter();
	const params = useLocalSearchParams<{ focus?: string }>();
	const ui = useProfileTheme();
	const { language } = useAppPreferences();
	const tr = React.useCallback((vi: string, en: string) => (language === 'vi' ? vi : en), [language]);

	const { queueStateUpdate } = useSyncHub();

	const scrollRef = React.useRef<ScrollView | null>(null);
	const sectionOffsetsRef = React.useRef<Record<string, number>>({});
	const focusHandledRef = React.useRef<string | null>(null);
	const fullNameRef = React.useRef<TextInput | null>(null);

	const [loadingInitial, setLoadingInitial] = useState(true);
	const [saving, setSaving] = useState(false);
	const [user, setUser] = useState<UserResponse | null>(null);

	const [fullName, setFullName] = useState('');
	const [email, setEmail] = useState('');
	const [phoneNumber, setPhoneNumber] = useState('');
	const [birthDate, setBirthDate] = useState<Date | null>(null);
	const [showDatePicker, setShowDatePicker] = useState(false);

	const [gender, setGender] = useState('');
	const [heightValue, setHeightValue] = useState('');
	const [weightValue, setWeightValue] = useState('');
	const [goal, setGoal] = useState('');

	const [avatarUrl, setAvatarUrl] = useState('');
	const [uploadProgress, setUploadProgress] = useState<number | null>(null);
	const [activeSelector, setActiveSelector] = useState<SelectorKind>(null);

	// Validation
	const { validateField, validateAll } = useFormValidation(language);
	const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
	const [touchedFields, setTouchedFields] = useState<Record<string, boolean>>({});

	const genderOptions: OptionItem[] = useMemo(
		() => [
			{ value: 'male', labelVi: 'Nam', labelEn: 'Male' },
			{ value: 'female', labelVi: 'Nữ', labelEn: 'Female' },
			{ value: 'other', labelVi: 'Khác', labelEn: 'Other' },
		],
		[]
	);

	const goalOptions: OptionItem[] = useMemo(
		() => [
			{ value: 'LOSE_WEIGHT', labelVi: 'Giảm cân', labelEn: 'Lose weight' },
			{ value: 'MAINTAIN_WEIGHT', labelVi: 'Giữ cân', labelEn: 'Maintain weight' },
			{ value: 'GAIN_MUSCLE', labelVi: 'Tăng cơ', labelEn: 'Gain muscle' },
			{ value: 'IMPROVE_ENDURANCE', labelVi: 'Tăng sức bền', labelEn: 'Improve endurance' },
			{ value: 'IMPROVE_SLEEP', labelVi: 'Ngủ tốt hơn', labelEn: 'Improve sleep' },
			{ value: 'REDUCE_STRESS', labelVi: 'Giảm căng thẳng', labelEn: 'Reduce stress' },
			{ value: 'OVERALL_HEALTH', labelVi: 'Cải thiện sức khỏe tổng thể', labelEn: 'Overall health' },
		],
		[]
	);

	const heightOptions: OptionItem[] = useMemo(
		() =>
			Array.from({ length: 101 }, (_, idx) => 150 + idx).map((v) => ({
				value: String(v),
				labelVi: `${v} cm`,
				labelEn: `${v} cm`,
			})),
		[]
	);

	const weightOptions: OptionItem[] = useMemo(
		() =>
			Array.from({ length: 141 }, (_, idx) => 60 + idx).map((v) => ({
				value: String(v),
				labelVi: `${v} kg`,
				labelEn: `${v} kg`,
			})),
		[]
	);

	const optionLabel = useCallback(
		(options: OptionItem[], value: string, fallback: string) => {
			const found = options.find((o) => o.value === value);
			if (!found) return fallback;
			return language === 'vi' ? found.labelVi : found.labelEn;
		},
		[language]
	);

	const setSectionOffset = useCallback(
		(key: string) => (event: LayoutChangeEvent) => {
			sectionOffsetsRef.current[key] = event.nativeEvent.layout.y;
		},
		[]
	);

	const scrollToSection = useCallback((key: string) => {
		const y = sectionOffsetsRef.current[key];
		if (typeof y === 'number') {
			scrollRef.current?.scrollTo({ y: Math.max(0, y - 20), animated: true });
		}
	}, []);

	const openSelector = useCallback((selector: Exclude<SelectorKind, null>) => {
		setActiveSelector(selector);
	}, []);

	const focusByKey = useCallback(
		(key: string) => {
			switch (key) {
				case 'avatar':
					scrollToSection('avatar');
					return;
				case 'full-name':
					scrollToSection('full-name');
					setTimeout(() => fullNameRef.current?.focus(), 240);
					return;
				case 'email':
					scrollToSection('email');
					return;
				case 'phone':
					scrollToSection('phone');
					return;
				case 'birth-year':
					scrollToSection('birth-year');
					setTimeout(() => setShowDatePicker(true), 280);
					return;
				case 'gender':
					scrollToSection('gender');
					setTimeout(() => openSelector('gender'), 280);
					return;
				case 'height':
					scrollToSection('height');
					setTimeout(() => openSelector('height'), 280);
					return;
				case 'weight':
					scrollToSection('weight');
					setTimeout(() => openSelector('weight'), 280);
					return;
				case 'goal':
					scrollToSection('goal');
					setTimeout(() => openSelector('goal'), 280);
					return;
				default:
					return;
			}
		},
		[openSelector, scrollToSection]
	);

	const applyProfileData = useCallback((data: UserResponse) => {
		setUser(data);
		setFullName(data.fullName || '');
		setEmail(data.email || '');
		setPhoneNumber(data.phoneNumber || '');
		setGender(data.gender || '');
		setHeightValue(data.height ? String(Math.round(data.height)) : '');
		setWeightValue(data.weight ? String(Math.round(data.weight)) : '');
		setGoal(data.goal || '');
		setAvatarUrl(data.avatarUrl || '');
		// Parse ISO date string "yyyy-MM-dd" from backend
		setBirthDate(data.birthDate ? new Date(data.birthDate + 'T00:00:00') : null);
	}, []);

	const fetchProfile = useCallback(
		async (silent = false) => {
			try {
				const local = await getCurrentUserProfile();
				if (local) {
					setFullName(local.fullName || '');
					setEmail(local.email || '');
					setPhoneNumber(local.phoneNumber || '');
					setGender(local.gender || '');
					setHeightValue(local.height ? String(Math.round(local.height)) : '');
					setWeightValue(local.weight ? String(Math.round(local.weight)) : '');
					setGoal(local.goal || '');
					setAvatarUrl(local.avatarUri || '');
					setBirthDate(local.birthDate ? new Date(local.birthDate + 'T00:00:00') : null);
				}
			} catch (err: any) {
				if (!silent) Alert.alert(tr('Lỗi tải', 'Load Error'), err.message);
			}
		},
		[tr]
	);

	const optimizeAvatar = useCallback(async (uri: string) => {
		const optimized = await ImageManipulator.manipulateAsync(
			uri,
			[{ resize: { width: 512 } }],
			{ compress: 0.82, format: ImageManipulator.SaveFormat.JPEG }
		);
		return optimized.uri;
	}, []);

	useEffect(() => {
		let active = true;
		fetchProfile()
			.catch(() => {
				if (!active) return;
			})
			.finally(() => {
				if (active) setLoadingInitial(false);
			});
		return () => {
			active = false;
		};
	}, [fetchProfile]);

	useEffect(() => {
		if (loadingInitial) return;
		const focus = typeof params.focus === 'string' ? params.focus : null;
		if (!focus || focusHandledRef.current === focus) return;
		focusHandledRef.current = focus;
		setTimeout(() => focusByKey(focus), 260);
	}, [focusByKey, loadingInitial, params.focus]);

	const handleDateChange = useCallback((event: DateTimePickerEvent, date?: Date) => {
		if (event.type === 'dismissed' || !date) {
			if (Platform.OS === 'android') setShowDatePicker(false);
			return;
		}
		setBirthDate(date);
		if (Platform.OS === 'android') setShowDatePicker(false);
	}, []);

	const handleSave = useCallback(async () => {
		// Validate all fields first
		const allErrors: Record<string, string> = {};
		
		const fullNameError = validateField('fullName', fullName);
		if (fullNameError) allErrors.fullName = fullNameError;
		
		const heightError = validateField('height', heightValue);
		if (heightError) allErrors.height = heightError;
		
		const weightError = validateField('weight', weightValue);
		if (weightError) allErrors.weight = weightError;
		
		// Mark all fields as touched and set errors
		setTouchedFields({ fullName: true, height: true, weight: true });
		setFieldErrors(allErrors);
		
		if (Object.keys(allErrors).length > 0) {
			return;
		}

		setSaving(true);
		setUploadProgress(null);
		try {
			const avatarChanged = avatarUrl !== (user?.avatarUrl || '');
			const isRemoteAvatarUrl = /^https?:\/\//i.test(avatarUrl);
			let finalAvatarUrl = avatarUrl || user?.avatarUrl;

			if (avatarChanged && avatarUrl && !isRemoteAvatarUrl) {
				if (canUploadAvatarToCloudinary()) {
					setUploadProgress(0);
					const uploaded = await uploadAvatarToCloudinary(avatarUrl, {
						maxSizeBytes: MAX_AVATAR_SIZE_BYTES,
						onProgress: (percent) => setUploadProgress(percent),
					});
					finalAvatarUrl = uploaded.secureUrl;
				}
				// Cloudinary not configured: avatar saved locally, will sync when configured
			}

			const localProfile = await getCurrentUserProfile();
			const cleanedName = fullName.trim();
			const updatedProfile = {
				...(localProfile || { fullName: cleanedName, email: email || '' }),
				fullName: cleanedName,
				phoneNumber: phoneNumber || localProfile?.phoneNumber,
				avatarUri: finalAvatarUrl || localProfile?.avatarUri,
				gender: (gender as 'male' | 'female' | 'other' | undefined) ?? localProfile?.gender,
				birthDate: birthDate ? birthDate.toISOString().split('T')[0] : localProfile?.birthDate,
				height: heightValue ? parseFloat(heightValue) : localProfile?.height,
				weight: weightValue ? parseFloat(weightValue) : localProfile?.weight,
				goal: goal || localProfile?.goal,
			};
			await setCurrentUserProfile(updatedProfile);

			// Sync to server (offline-safe: queued if no network)
			void queueStateUpdate('UPDATE_PROFILE', {
				fullName: updatedProfile.fullName,
				birthDate: updatedProfile.birthDate,
				gender: updatedProfile.gender,
				height: updatedProfile.height,
				weight: updatedProfile.weight,
				goal: updatedProfile.goal,
				...(finalAvatarUrl ? { avatarUrl: finalAvatarUrl } : {}),
			});

			toast.success(tr('Lưu hồ sơ thành công!', 'Profile saved successfully!'));
			router.back();
		} catch (err: any) {
			toast.error(err.message || tr('Có lỗi xảy ra', 'An error occurred'));
		} finally {
			setUploadProgress(null);
			setSaving(false);
		}
	}, [
		avatarUrl,
		birthDate,
		fullName,
		gender,
		goal,
		heightValue,
		phoneNumber,
		queueStateUpdate,
		router,
		tr,
		weightValue,
	]);

	const pickAvatarFromLibrary = useCallback(async () => {
		const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
		if (!permission.granted) {
			Alert.alert(
				tr('Quyền truy cập bị từ chối', 'Permission Denied'),
				tr('Vui lòng cấp quyền thư viện ảnh để chọn avatar.', 'Please allow photo library access to select an avatar.')
			);
			return;
		}

		const result = await ImagePicker.launchImageLibraryAsync({
			mediaTypes: ImagePicker.MediaTypeOptions.Images,
			allowsEditing: true,
			aspect: [1, 1],
			quality: 0.8,
		});

		if (!result.canceled && result.assets[0]?.uri) {
			try {
				const optimizedUri = await optimizeAvatar(result.assets[0].uri);
				await validateAvatarFileOrThrow(optimizedUri, MAX_AVATAR_SIZE_BYTES);
				setAvatarUrl(optimizedUri);
			} catch {
				try {
					await validateAvatarFileOrThrow(result.assets[0].uri, MAX_AVATAR_SIZE_BYTES);
					setAvatarUrl(result.assets[0].uri);
				} catch (validationErr: any) {
					Alert.alert(tr('Avatar không hợp lệ', 'Invalid Avatar'), validationErr?.message || 'Invalid avatar file.');
				}
			}
		}
	}, [optimizeAvatar, tr]);

	const takeAvatarPhoto = useCallback(async () => {
		const permission = await ImagePicker.requestCameraPermissionsAsync();
		if (!permission.granted) {
			Alert.alert(
				tr('Quyền truy cập bị từ chối', 'Permission Denied'),
				tr('Vui lòng cấp quyền camera để chụp avatar.', 'Please allow camera access to take an avatar photo.')
			);
			return;
		}

		const result = await ImagePicker.launchCameraAsync({ allowsEditing: true, aspect: [1, 1], quality: 0.8 });
		if (!result.canceled && result.assets[0]?.uri) {
			try {
				const optimizedUri = await optimizeAvatar(result.assets[0].uri);
				await validateAvatarFileOrThrow(optimizedUri, MAX_AVATAR_SIZE_BYTES);
				setAvatarUrl(optimizedUri);
			} catch {
				try {
					await validateAvatarFileOrThrow(result.assets[0].uri, MAX_AVATAR_SIZE_BYTES);
					setAvatarUrl(result.assets[0].uri);
				} catch (validationErr: any) {
					Alert.alert(tr('Avatar không hợp lệ', 'Invalid Avatar'), validationErr?.message || 'Invalid avatar file.');
				}
			}
		}
	}, [optimizeAvatar, tr]);

	const handleSelectAvatar = useCallback(() => {
		Alert.alert(tr('Đổi Avatar', 'Change Avatar'), tr('Chọn nguồn ảnh', 'Choose image source'), [
			{ text: tr('Thư viện ảnh', 'Photo Library'), onPress: () => void pickAvatarFromLibrary() },
			{ text: tr('Chụp ảnh', 'Take Photo'), onPress: () => void takeAvatarPhoto() },
			...(avatarUrl
				? [
						{
							text: tr('Xóa ảnh hiện tại', 'Remove current image'),
							style: 'destructive' as const,
							onPress: () => setAvatarUrl(''),
						},
					]
				: []),
			{ text: tr('Hủy', 'Cancel'), style: 'cancel' },
		]);
	}, [avatarUrl, pickAvatarFromLibrary, takeAvatarPhoto, tr]);

	const activeOptions = useMemo(() => {
		if (activeSelector === 'gender') return genderOptions;
		if (activeSelector === 'height') return heightOptions;
		if (activeSelector === 'weight') return weightOptions;
		if (activeSelector === 'goal') return goalOptions;
		return [];
	}, [activeSelector, genderOptions, goalOptions, heightOptions, weightOptions]);

	const activeSelectorTitle = useMemo(() => {
		switch (activeSelector) {
			case 'gender':
				return tr('Chọn giới tính', 'Select gender');
			case 'height':
				return tr('Chọn chiều cao', 'Select height');
			case 'weight':
				return tr('Chọn cân nặng', 'Select weight');
			case 'goal':
				return tr('Chọn mục tiêu', 'Select goal');
			default:
				return '';
		}
	}, [activeSelector, tr]);

	const activeValue = useMemo(() => {
		if (activeSelector === 'gender') return gender;
		if (activeSelector === 'height') return heightValue;
		if (activeSelector === 'weight') return weightValue;
		if (activeSelector === 'goal') return goal;
		return '';
	}, [activeSelector, gender, goal, heightValue, weightValue]);

	const handleSelectOption = useCallback(
		(value: string) => {
			if (activeSelector === 'gender') setGender(value);
			if (activeSelector === 'height') setHeightValue(value);
			if (activeSelector === 'weight') setWeightValue(value);
			if (activeSelector === 'goal') setGoal(value);
			setActiveSelector(null);
		},
		[activeSelector]
	);

	if (loadingInitial) {
		return (
			<View style={[styles.screen, { backgroundColor: ui.pageBackground, justifyContent: 'center', alignItems: 'center' }]}>
				<ActivityIndicator size="large" color={ui.primaryButton} />
			</View>
		);
	}

	return (
		<>
			<SafeAreaView style={{ flex: 1, backgroundColor: ui.pageBackground }}>
				<StatusBar
					barStyle={ui.isDark ? 'light-content' : 'dark-content'}
					backgroundColor={ui.pageBackground}
					translucent={false}
				/>
				<KeyboardAvoidingView
					style={{ flex: 1 }}
					behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
					keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 20}
				>
					<ScrollView ref={scrollRef} style={[styles.screen, { backgroundColor: ui.pageBackground }]} contentContainerStyle={styles.content}>
				<View style={styles.header}>
					<Pressable onPress={() => router.back()} style={styles.backButton}>
						<MaterialIcons name="arrow-back-ios" size={18} color={ui.textPrimary} />
					</Pressable>
					<View style={styles.headerCenter}>
						<Text style={[styles.title, { color: ui.textPrimary }]}>{tr('Chỉnh sửa hồ sơ', 'Edit Profile')}</Text>
						<Text style={[styles.subtitle, { color: ui.textSecondary }]}>
							{tr('Cập nhật thông tin cá nhân chuyên nghiệp', 'Update your personal profile information')}
						</Text>
					</View>
					<View style={{ width: 30 }} />
				</View>

				<View style={[styles.heroCard, { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder }]} onLayout={setSectionOffset('avatar')}>
					<View style={styles.heroAccent} />
					<View style={styles.avatarRow}>
						<View
							style={[
								styles.avatarShell,
								{
									borderColor: 'rgba(255, 255, 255, 0.95)',
									backgroundColor: 'rgba(255, 255, 255, 0.95)',
								},
							]}
						> 
							{avatarUrl ? (
								<Image source={{ uri: avatarUrl }} style={styles.avatarImage} contentFit="cover" />
							) : (
								<View style={[styles.avatarCircle, { backgroundColor: ui.inputBackground, borderColor: ui.divider }]}> 
									<MaterialIcons name="person" size={34} color={ui.textSecondary} />
								</View>
							)}
						</View>
						<View style={styles.avatarMeta}>
							<Text style={[styles.avatarName, { color: ui.textPrimary }]} numberOfLines={1}>
								{fullName}
							</Text>
							<Text style={[styles.avatarEmail, { color: ui.textSecondary }]} numberOfLines={1}>
								{email}
							</Text>
							<Pressable onPress={handleSelectAvatar} style={[styles.uploadBtn, { backgroundColor: ui.chipBackground, borderColor: ui.chipBorder }]}> 
								<MaterialIcons name="photo-camera" size={16} color={ui.primaryButton} />
								<Text style={[styles.uploadText, { color: ui.textPrimary }]}>{tr('Đổi ảnh đại diện', 'Change avatar')}</Text>
							</Pressable>
						</View>
					</View>

					{uploadProgress !== null && (
						<View style={styles.uploadProgressWrap}>
							<Text style={[styles.uploadProgressText, { color: ui.textSecondary }]}>
								{tr('Đang upload avatar', 'Uploading avatar')}: {uploadProgress}%
							</Text>
							<View style={[styles.uploadProgressTrack, { backgroundColor: ui.divider }]}>
								<View
									style={[
										styles.uploadProgressFill,
										{
											width: `${Math.max(0, Math.min(100, uploadProgress))}%`,
											backgroundColor: ui.successColor,
										},
									]}
								/>
							</View>
						</View>
					)}
				</View>

				<View style={[styles.card, { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder }]}>
					<Text style={[styles.sectionTitle, { color: ui.textPrimary }]}>{tr('Thông tin cơ bản', 'Basic Information')}</Text>

					<View style={styles.inputWrap} onLayout={setSectionOffset('full-name')}>
						<View style={styles.editableLabelRow}>
							<Text style={[styles.inputLabel, { color: ui.textSecondary }]}>{tr('Họ và tên', 'Full name')}</Text>
							<MaterialIcons name="edit" size={12} color={ui.primaryButton} />
						</View>
						<TextInput
							ref={fullNameRef}
							style={[
								styles.inputField,
								{
									backgroundColor: ui.inputBackground,
									borderColor: fieldErrors.fullName ? ui.errorColor : ui.primaryButton,
									color: ui.textPrimary,
								},
							]}
							value={fullName}
							onChangeText={(text) => {
								setFullName(text);
								if (touchedFields.fullName) {
									const error = validateField('fullName', text);
									setFieldErrors((prev) => ({ ...prev, fullName: error || '' }));
								}
							}}
							onBlur={() => {
								setTouchedFields((prev) => ({ ...prev, fullName: true }));
								const error = validateField('fullName', fullName);
								setFieldErrors((prev) => ({ ...prev, fullName: error || '' }));
							}}
							placeholder={tr('Nhập họ và tên', 'Enter full name')}
							placeholderTextColor={ui.textMuted}
							autoCorrect={false}
							autoCapitalize="words"
							keyboardType="default"
							blurOnSubmit={false}
							showSoftInputOnFocus={true}
						/>
						{touchedFields.fullName && fieldErrors.fullName && (
							<View style={styles.errorRow}>
								<MaterialIcons name="error-outline" size={14} color={ui.errorColor} />
								<Text style={[styles.errorText, { color: ui.errorColor }]}>{fieldErrors.fullName}</Text>
							</View>
						)}
					</View>

					<ReadonlyField
						label={tr('Email', 'Email')}
						value={email || '--'}
						icon="mail"
						ui={ui}
						onLayout={setSectionOffset('email')}
					/>

					<View style={styles.inputWrap} onLayout={setSectionOffset('phone')}>
						<ReadonlyField
							label={tr('Số điện thoại', 'Phone number')}
							value={phoneNumber || '--'}
							icon="call"
							ui={ui}
						/>
						<Pressable
							onPress={() => router.push('/profile-actions/change-phone' as any)}
							style={[styles.linkBtn, { backgroundColor: ui.chipBackground, borderColor: ui.chipBorder }]}
						>
							<MaterialIcons name="edit" size={14} color={ui.primaryButton} />
							<Text style={[styles.linkBtnText, { color: ui.textPrimary }]}>
								{tr('Đổi số điện thoại (xác thực mật khẩu)', 'Change phone number (verify password)')}
							</Text>
						</Pressable>
					</View>
				</View>

				<View style={[styles.card, { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder }]}>
					<Text style={[styles.sectionTitle, { color: ui.textPrimary }]}>{tr('Thông tin sức khỏe & mục tiêu', 'Health & Goals')}</Text>

					<SelectField
						label={tr('Ngày sinh', 'Date of birth')}
						value={formatDateLabel(birthDate, language)}
						icon="cake"
						ui={ui}
						onPress={() => setShowDatePicker((prev) => !prev)}
						onLayout={setSectionOffset('birth-year')}
					/>

					{showDatePicker && (
						<View style={[styles.datePickerWrap, { backgroundColor: ui.cardBackground, borderColor: ui.divider }]}>
							<View style={[styles.datePickerHeader, { borderBottomColor: ui.divider }]}>
								<MaterialIcons name="event" size={16} color={ui.primaryButton} />
								<Text style={[styles.datePickerTitle, { color: ui.textPrimary }]}>{tr('Chọn ngày sinh', 'Pick date of birth')}</Text>
							</View>

							<DateTimePicker
								value={birthDate || new Date(2000, 0, 1)}
								mode="date"
								display={Platform.OS === 'ios' ? 'inline' : 'default'}
								themeVariant={ui.isDark ? 'dark' : 'light'}
								textColor={ui.textPrimary}
								accentColor={ui.primaryButton}
								maximumDate={new Date()}
								onChange={handleDateChange}
							/>
							{Platform.OS === 'ios' && (
								<View style={styles.iosDateActions}>
									<Pressable onPress={() => setShowDatePicker(false)} style={[styles.iosDateBtn, { backgroundColor: ui.chipBackground, borderColor: ui.chipBorder }]}>
										<Text style={[styles.iosDateBtnText, { color: ui.textPrimary }]}>{tr('Xong', 'Done')}</Text>
									</Pressable>
								</View>
							)}
						</View>
					)}

					<SelectField
						label={tr('Giới tính', 'Gender')}
						value={optionLabel(genderOptions, gender, tr('Chọn giới tính', 'Select gender'))}
						icon="wc"
						ui={ui}
						onPress={() => openSelector('gender')}
						onLayout={setSectionOffset('gender')}
					/>

					<View style={styles.rowGrid}>
						<SelectField
							label={tr('Chiều cao', 'Height')}
							value={heightValue ? `${heightValue} cm` : tr('Chọn chiều cao', 'Select height')}
							icon="straighten"
							ui={ui}
							onPress={() => openSelector('height')}
							onLayout={setSectionOffset('height')}
							compact
							error={touchedFields.height ? fieldErrors.height : undefined}
						/>

						<SelectField
							label={tr('Cân nặng', 'Weight')}
							value={weightValue ? `${weightValue} kg` : tr('Chọn cân nặng', 'Select weight')}
							icon="monitor-weight"
							ui={ui}
							onPress={() => openSelector('weight')}
							onLayout={setSectionOffset('weight')}
							compact
							error={touchedFields.weight ? fieldErrors.weight : undefined}
						/>
					</View>

					<SelectField
						label={tr('Mục tiêu', 'Goal')}
						value={optionLabel(goalOptions, goal, tr('Chọn mục tiêu', 'Select goal'))}
						icon="flag"
						ui={ui}
						onPress={() => openSelector('goal')}
						onLayout={setSectionOffset('goal')}
					/>
				</View>

				<Pressable onPress={handleSave} disabled={saving} style={[styles.saveBtn, { backgroundColor: saving ? ui.textMuted : ui.primaryButton }]}> 
					{saving ? (
						<View style={styles.saveLoadingWrap}>
							<ActivityIndicator color="#fff" />
							<Text style={styles.saveText}>
								{uploadProgress !== null ? `${tr('Đang upload', 'Uploading')} ${uploadProgress}%` : tr('Đang lưu...', 'Saving...')}
							</Text>
						</View>
					) : (
						<Text style={styles.saveText}>{tr('Lưu thay đổi', 'Save changes')}</Text>
					)}
				</Pressable>
			</ScrollView>
				</KeyboardAvoidingView>
			</SafeAreaView>

			{/* Modal for Height & Weight — native iOS wheel picker */}
		<HeightWeightModal
			visible={activeSelector === 'height'}
			mode="height"
			currentValue={heightValue}
			onConfirm={(v) => setHeightValue(v)}
			onClose={() => setActiveSelector(null)}
			label={tr('Chiều cao', 'Height')}
			ui={ui}
			language={language}
		/>
		<HeightWeightModal
			visible={activeSelector === 'weight'}
			mode="weight"
			currentValue={weightValue}
			onConfirm={(v) => setWeightValue(v)}
			onClose={() => setActiveSelector(null)}
			label={tr('Cân nặng', 'Weight')}
			ui={ui}
			language={language}
		/>

		{/* Modal for Gender & Goal — card-style list */}
		<Modal visible={activeSelector === 'gender' || activeSelector === 'goal'} transparent animationType="slide" onRequestClose={() => setActiveSelector(null)}>
			{/* Solid fill — covers the form behind completely, no bleed-through */}
			<View style={[StyleSheet.absoluteFill, { backgroundColor: ui.pageBackground }]}>
				{/* Tap outside card to dismiss */}
				<Pressable
					style={{ flex: 1 }}
					onPress={() => setActiveSelector(null)}
					pointerEvents="box-only"
				/>
				<View style={[styles.modalCard, { backgroundColor: ui.cardBackground, borderTopLeftRadius: 24, borderTopRightRadius: 24 }]}>
					<View style={styles.modalHeader}>
						<Text style={[styles.modalTitle, { color: ui.textPrimary }]}>{activeSelectorTitle}</Text>
						<Pressable onPress={() => setActiveSelector(null)}>
							<MaterialIcons name="close" size={20} color={ui.textSecondary} />
						</Pressable>
					</View>

					<FlatList
						data={activeOptions}
						keyExtractor={(item) => item.value}
						showsVerticalScrollIndicator={false}
						renderItem={({ item }) => {
							const selected = item.value === activeValue;
							return (
								<Pressable
									onPress={() => handleSelectOption(item.value)}
									style={[
										styles.optionRow,
										{
											backgroundColor: selected ? ui.chipActiveBackground : ui.chipBackground,
											borderColor: selected ? ui.chipActiveBorder : ui.chipBorder,
										},
									]}
								>
									<Text style={[styles.optionText, { color: ui.textPrimary }]}>
										{language === 'vi' ? item.labelVi : item.labelEn}
									</Text>
									{selected && <MaterialIcons name="check-circle" size={18} color={ui.successColor} />}
								</Pressable>
							);
						}}
						contentContainerStyle={styles.optionList}
					/>
				</View>
			</View>
		</Modal>
		</>
	);
}

function ReadonlyField({ label, value, icon, ui, onLayout }: any) {
	return (
		<View style={styles.inputWrap} onLayout={onLayout}>
			<View style={styles.readonlyLabelRow}>
				<Text style={[styles.inputLabel, { color: ui.textSecondary }]}>{label}</Text>
				<MaterialIcons name="lock" size={12} color={ui.textMuted} />
			</View>
			<View style={[styles.readonlyField, { backgroundColor: ui.inputBackground, borderColor: ui.divider }]}> 
				<MaterialIcons name={icon} size={15} color={ui.textMuted} />
				<Text style={[styles.readonlyText, { color: ui.textPrimary }]} numberOfLines={1}>
					{value}
				</Text>
			</View>
		</View>
	);
}

function SelectField({ label, value, icon, ui, onPress, onLayout, compact, error }: any) {
	return (
		<View style={[styles.inputWrap, compact && { flex: 1 }]} onLayout={onLayout}>
			<View style={styles.editableLabelRow}>
				<Text style={[styles.inputLabel, { color: ui.textSecondary }]}>{label}</Text>
				<MaterialIcons name="edit" size={12} color={ui.primaryButton} />
			</View>
			<Pressable
				onPress={onPress}
				style={({ pressed }) => [
					styles.selectField,
					{ backgroundColor: ui.inputBackground, borderColor: error ? ui.errorColor : ui.primaryButton },
					pressed && { opacity: 0.86 },
				]}
			>
				<View style={styles.selectLeft}>
					<MaterialIcons name={icon} size={15} color={ui.textMuted} />
					<Text style={[styles.selectValue, { color: ui.textPrimary }]} numberOfLines={1}>
						{value}
					</Text>
				</View>
				<MaterialIcons name="keyboard-arrow-down" size={20} color={ui.textSecondary} />
			</Pressable>
			{error && (
				<View style={styles.errorRow}>
					<MaterialIcons name="error-outline" size={14} color={ui.errorColor} />
					<Text style={[styles.errorText, { color: ui.errorColor }]}>{error}</Text>
				</View>
			)}
		</View>
	);
}

/**
 * HeightWeightModal — Professional iOS-style wheel picker for Height and Weight.
 *
 * The @react-native-picker/picker is used here because:
 *   - It renders a native iOS wheel picker (UIPickerView) which is the gold standard
 *     for numeric value selection on iOS and matches Apple Health app UX.
 *   - The picker maintains its own internal selection state — it never emits
 *     onValueChange during layout/mount, only on actual user spin.
 *   - This avoids ALL issues from the previous custom ScrollView/FlatList approaches
 *     which fired onMomentumScrollEnd / layout events during modal animation,
 *     causing the modal to close before the user could interact.
 *
 * UX flow:
 *   1. User taps "Chiều cao" or "Cân nặng" field in the form
 *   2. Modal slides up with the native wheel picker, pre-scrolled to current value
 *   3. User spins the wheel to select — no state change yet, picker is "live"
 *   4. User taps "Xác nhận" (Confirm) to commit the selection and close modal
 *   5. onConfirm(newValue) updates the parent form state
 *
 * Props (passed from EditProfileScreen):
 *   visible       — whether the modal is shown
 *   mode          — 'height' | 'weight'
 *   currentValue  — the currently saved value (used to pre-scroll the wheel)
 *   onConfirm     — called with new string value when user confirms
 *   onClose       — called when user dismisses without confirming
 *   label         — display label for the picker header
 *   ui / language — theme and i18n
 */
function HeightWeightModal({
	visible,
	mode,
	currentValue,
	onConfirm,
	onClose,
	label,
	ui,
	language,
}: {
	visible: boolean;
	mode: 'height' | 'weight';
	currentValue: string;
	onConfirm: (v: string) => void;
	onClose: () => void;
	label: string;
	ui: ReturnType<typeof useProfileTheme>;
	language: 'vi' | 'en';
}) {
	const min = mode === 'height' ? 150 : 60;
	const max = mode === 'height' ? 250 : 200;
	const unit = mode === 'height' ? 'cm' : 'kg';

	// The picker controls its own selected value internally.
	// Default to the currently saved value (parsed, clamped to range).
	const initialValue = Math.max(min, Math.min(max, parseInt(currentValue, 10) || min));
	const [selected, setSelected] = React.useState(String(initialValue));

	// When the modal becomes visible and the saved value changes,
	// reset the picker's internal state to match.
	React.useEffect(() => {
		if (visible) {
			const val = Math.max(min, Math.min(max, parseInt(currentValue, 10) || min));
			setSelected(String(val));
		}
	}, [visible, currentValue]);

	const handleConfirm = () => {
		onConfirm(selected);
		onClose();
	};

	return (
		<Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
			{/* Solid fill — covers the form behind completely, no bleed-through */}
			<View style={[StyleSheet.absoluteFill, { backgroundColor: ui.pageBackground }]}>
				{/* Tap outside card to dismiss */}
				<Pressable
					style={{ flex: 1 }}
					onPress={onClose}
					// Consume presses so they don't reach the form behind
					pointerEvents="box-only"
				/>
				<View style={[styles.hwmCard, { backgroundColor: ui.cardBackground, borderTopLeftRadius: 24, borderTopRightRadius: 24 }]}>
					{/* Header */}
					<View style={[styles.hwmHeader, { borderBottomColor: ui.divider }]}>
						<Text style={[styles.hwmTitle, { color: ui.textPrimary }]}>{label}</Text>
					</View>

					{/* Native wheel picker */}
					<View style={styles.hwmPickerWrap}>
						<Picker
							selectedValue={selected}
							onValueChange={(itemValue) => setSelected(String(itemValue))}
							style={{ flex: 1 }}
							itemStyle={{ fontSize: 22, fontWeight: '600', color: ui.textPrimary }}
						>
							{Array.from({ length: max - min + 1 }, (_, i) => min + i).map((v) => (
								<Picker.Item key={v} label={`${v} ${unit}`} value={String(v)} />
							))}
						</Picker>
					</View>

					{/* Action buttons */}
					<View style={styles.hwmActions}>
						<Pressable
							onPress={onClose}
							style={({ pressed }) => [
								styles.hwmCancelBtn,
								{ backgroundColor: ui.chipBackground, borderColor: ui.chipBorder },
								pressed && { opacity: 0.6 },
							]}
						>
							<Text style={[styles.hwmCancelText, { color: ui.textSecondary }]}>
								{language === 'vi' ? 'Hủy' : 'Cancel'}
							</Text>
						</Pressable>
						<Pressable
							onPress={handleConfirm}
							style={({ pressed }) => [
								styles.hwmConfirmBtn,
								{ backgroundColor: ui.primaryButton },
								pressed && { opacity: 0.8 },
							]}
						>
							<Text style={styles.hwmConfirmText}>
								{language === 'vi' ? 'Xác nhận' : 'Confirm'}
							</Text>
						</Pressable>
					</View>
				</View>
			</View>
		</Modal>
	);
}

/**
 * NumberPicker — Legacy wrapper for the HeightWeightModal.
 * Kept for backwards compatibility with the existing EditProfileScreen structure.
 * All picker logic is delegated to HeightWeightModal above.
 */
function NumberPicker({}: any) {
	return null;
}

const styles = StyleSheet.create({
	screen: { flex: 1 },
	content: { padding: 16, paddingBottom: 40, gap: 14 },
	header: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		marginBottom: 4,
	},
	backButton: {
		width: 30,
		height: 30,
		alignItems: 'center',
		justifyContent: 'center',
	},
	headerCenter: {
		flex: 1,
		alignItems: 'center',
		gap: 2,
	},
	title: { fontSize: 20, fontWeight: '800' },
	subtitle: { fontSize: 12, fontWeight: '500' },
	heroCard: {
		borderRadius: 20,
		borderWidth: 1,
		padding: 14,
		gap: 12,
		overflow: 'hidden',
	},
	heroAccent: {
		position: 'absolute',
		top: 0,
		left: 0,
		right: 0,
		height: 4,
		backgroundColor: '#0ea5e9',
	},
	avatarRow: {
		flexDirection: 'row',
		gap: 12,
		alignItems: 'center',
	},
	avatarCircle: {
		width: 78,
		height: 78,
		borderRadius: 39,
		borderWidth: 1,
		alignItems: 'center',
		justifyContent: 'center',
	},
	avatarShell: {
		width: 86,
		height: 86,
		borderRadius: 43,
		borderWidth: 1,
		padding: 2,
		shadowColor: '#0f172a',
		shadowOffset: { width: 0, height: 4 },
		shadowOpacity: 0.18,
		shadowRadius: 8,
	},
	avatarImage: {
		width: '100%',
		height: '100%',
		borderRadius: 39,
	},
	avatarMeta: {
		flex: 1,
		gap: 4,
	},
	avatarName: {
		fontSize: 17,
		fontWeight: '800',
	},
	avatarEmail: {
		fontSize: 12,
		fontWeight: '500',
	},
	uploadBtn: {
		marginTop: 6,
		alignSelf: 'flex-start',
		paddingHorizontal: 12,
		paddingVertical: 8,
		borderRadius: 10,
		borderWidth: 1,
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
	},
	uploadText: { fontSize: 12, fontWeight: '700' },
	uploadProgressWrap: { gap: 6 },
	uploadProgressText: { fontSize: 12, fontWeight: '600' },
	uploadProgressTrack: { height: 7, borderRadius: 999, overflow: 'hidden' },
	uploadProgressFill: { height: '100%', borderRadius: 999 },
	card: {
		borderRadius: 20,
		borderWidth: 1,
		padding: 14,
		gap: 12,
	},
	sectionTitle: {
		fontSize: 16,
		fontWeight: '800',
		marginBottom: 2,
	},
	inputWrap: { gap: 6 },
	inputLabel: { fontSize: 12, fontWeight: '700' },
	editableLabelRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 4,
	},
	errorRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 4,
		marginTop: 2,
	},
	errorText: {
		fontSize: 11,
		fontWeight: '600',
	},
	inputField: {
		borderWidth: 1,
		borderRadius: 12,
		paddingHorizontal: 12,
		paddingVertical: 12,
		fontSize: 15,
		fontWeight: '600',
	},
	readonlyField: {
		borderWidth: 1,
		borderRadius: 12,
		paddingHorizontal: 12,
		paddingVertical: 12,
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
		opacity: 0.75,
	},
	readonlyLabelRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 4,
	},
	readonlyText: {
		flex: 1,
		fontSize: 14,
		fontWeight: '600',
		fontStyle: 'italic',
	},
	linkBtn: {
		marginTop: 8,
		borderWidth: 1,
		borderRadius: 10,
		paddingHorizontal: 12,
		paddingVertical: 9,
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
	},
	linkBtnText: {
		fontSize: 12,
		fontWeight: '700',
		flex: 1,
	},
	selectField: {
		borderWidth: 1,
		borderRadius: 12,
		paddingHorizontal: 12,
		paddingVertical: 12,
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		gap: 8,
	},
	selectLeft: {
		flex: 1,
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
	},
	selectValue: {
		flex: 1,
		fontSize: 14,
		fontWeight: '600',
	},
	rowGrid: {
		flexDirection: 'row',
		gap: 10,
		marginTop: 8,
		marginBottom: 16,
	},
	datePickerWrap: {
		borderWidth: 1,
		borderRadius: 12,
		overflow: 'hidden',
	},
	datePickerHeader: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
		paddingHorizontal: 12,
		paddingTop: 12,
		paddingBottom: 10,
		borderBottomWidth: 1,
	},
	datePickerTitle: {
		fontSize: 13,
		fontWeight: '700',
	},
	iosDateActions: {
		flexDirection: 'row',
		justifyContent: 'flex-end',
		paddingHorizontal: 12,
		paddingBottom: 10,
	},
	iosDateBtn: {
		borderWidth: 1,
		borderRadius: 10,
		paddingHorizontal: 12,
		paddingVertical: 6,
	},
	iosDateBtnText: {
		fontSize: 12,
		fontWeight: '700',
	},
	saveBtn: {
		marginTop: 6,
		borderRadius: 14,
		alignItems: 'center',
		justifyContent: 'center',
		paddingVertical: 14,
	},
	saveLoadingWrap: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
	},
	saveText: {
		color: '#ffffff',
		fontSize: 15,
		fontWeight: '800',
	},
	modalCard: {
		maxHeight: '65%',
		paddingTop: 12,
	},
	modalHeader: {
		paddingHorizontal: 14,
		paddingBottom: 10,
		flexDirection: 'row',
		justifyContent: 'space-between',
		alignItems: 'center',
	},
	modalTitle: {
		fontSize: 16,
		fontWeight: '800',
	},
	numberPickerContainer: {
		borderTopWidth: 1,
		borderColor: 'rgba(128, 128, 128, 0.2)',
		paddingBottom: 28,
	},
	numberPickerHeader: {
		alignItems: 'center',
		paddingTop: 8,
		paddingBottom: 6,
		gap: 8,
	},
	numberPickerLabel: {
		fontSize: 12,
		fontWeight: '700',
		letterSpacing: 0.5,
		textTransform: 'uppercase',
	},
	stepperRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 16,
	},
	stepperBtn: {
		width: 44,
		height: 44,
		borderRadius: 22,
		borderWidth: 1.5,
		alignItems: 'center',
		justifyContent: 'center',
	},
	valueDisplay: {
		flexDirection: 'row',
		alignItems: 'baseline',
		borderWidth: 1.5,
		borderRadius: 16,
		paddingHorizontal: 20,
		paddingVertical: 8,
		gap: 4,
		minWidth: 120,
		justifyContent: 'center',
	},
	valueDisplayText: {
		fontSize: 28,
		fontWeight: '900',
		letterSpacing: -0.5,
	},
	valueDisplayUnit: {
		fontSize: 14,
		fontWeight: '700',
	},
	pickerScrollWrap: {
		height: 220,
		position: 'relative',
		overflow: 'hidden',
	},
	previewStrip: {
		marginTop: 16,
	},
	previewStripContent: {
		gap: 8,
		paddingHorizontal: 4,
	},
	previewItem: {
		paddingHorizontal: 10,
		paddingVertical: 6,
		borderRadius: 8,
		borderWidth: 1,
		borderColor: 'transparent',
	},
	previewItemText: {
		fontSize: 13,
		fontWeight: '600',
	},
	optionList: {
		paddingHorizontal: 12,
		paddingBottom: 24,
		gap: 8,
	},
	optionRow: {
		borderWidth: 1,
		borderRadius: 12,
		paddingHorizontal: 12,
		paddingVertical: 12,
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
	},
	hwmCard: {
		borderTopLeftRadius: 24,
		borderTopRightRadius: 24,
		 paddingTop: 8,
		paddingBottom: 36,
	},
	hwmHeader: {
		alignItems: 'center',
		paddingVertical: 14,
		borderBottomWidth: 1,
	},
	hwmTitle: {
		fontSize: 17,
		fontWeight: '700',
	},
	hwmPickerWrap: {
		height: 180,
		overflow: 'hidden',
	},
	hwmActions: {
		flexDirection: 'row',
		paddingHorizontal: 16,
		paddingTop: 12,
		gap: 12,
	},
	hwmCancelBtn: {
		flex: 1,
		paddingVertical: 14,
		borderRadius: 14,
		borderWidth: 1.5,
		alignItems: 'center',
	},
	hwmCancelText: {
		fontSize: 16,
		fontWeight: '700',
	},
	hwmConfirmBtn: {
		flex: 1,
		paddingVertical: 14,
		borderRadius: 14,
		alignItems: 'center',
	},
	hwmConfirmText: {
		fontSize: 16,
		fontWeight: '800',
		color: '#fff',
	},
	optionText: {
		fontSize: 14,
		fontWeight: '700',
	},
});
