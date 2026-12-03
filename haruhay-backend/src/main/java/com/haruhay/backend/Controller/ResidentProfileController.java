package com.haruhay.backend.Controller;

import com.haruhay.backend.error.FlowException;
import com.haruhay.backend.Entity.ResidentProfileModels.*;
import com.haruhay.backend.Service.ResidentProfileService;
import com.haruhay.backend.storage.PrivateImage;
import jakarta.validation.Valid;
import java.security.Principal;
import java.util.Map;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequestMapping("/api")
public class ResidentProfileController {
    private final ResidentProfileService profiles;

    public ResidentProfileController(ResidentProfileService profiles) {
        this.profiles = profiles;
    }

    @PutMapping(path="/resident/profile", consumes=MediaType.APPLICATION_JSON_VALUE)
    public Map<String,Object> save(Principal user, @Valid @RequestBody Profile profile) {
        return profiles.save(user.getName(), profile, null, false);
    }

    @PutMapping(path="/resident/profile", consumes=MediaType.MULTIPART_FORM_DATA_VALUE)
    public Map<String,Object> saveWithPhoto(Principal user, @Valid @RequestPart("profile") Profile profile,
            @RequestPart(name="photo", required=false) MultipartFile photo,
            @RequestParam(defaultValue="false") boolean removePhoto) {
        if (photo != null && removePhoto)
            throw new FlowException(400, "PROFILE_PHOTO_INVALID", "Choose either a new photo or removal.");
        var image = photo == null ? null : PrivateImage.read(photo, "PROFILE_PHOTO_INVALID");
        return profiles.save(user.getName(), profile, image, removePhoto);
    }

    @GetMapping("/resident/profile/photo")
    public ResponseEntity<byte[]> photo(Principal user) {
        return profiles.photo(user.getName()).map(image -> PrivateImage.response(image.type(), image.data()))
            .orElseGet(() -> ResponseEntity.notFound().build());
    }

    @PostMapping("/resident/profile/email")
    public Map<String,String> requestEmail(Principal user, @Valid @RequestBody EmailRequest request) {
        return profiles.requestEmail(user.getName(), request);
    }

    @PostMapping("/public/profile/email/verify")
    public Map<String,String> verify(Principal user, @Valid @RequestBody EmailVerification request) {
        return profiles.verify(user == null ? null : user.getName(), request);
    }
}
