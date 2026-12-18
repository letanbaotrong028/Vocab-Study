# VOCABSTUDY
## PRODUCT REQUIREMENTS DOCUMENT (PRD)

**Tên sản phẩm:** VocabStudy  
**Phiên bản tài liệu:** 1.1 — Cập nhật theo phạm vi tính năng đã chốt  
**Loại sản phẩm:** Nền tảng học từ vựng tiếng Anh trên website  
**Đối tượng:** Người học tiếng Anh, học sinh, sinh viên, người ôn IELTS/TOEIC và người tự học  
**Mục tiêu:** Xây dựng sản phẩm thực tế có thể phục vụ người dùng, không chỉ là một dự án demo.

---

# 1. TỔNG QUAN SẢN PHẨM

## 1.1. Giới thiệu

VocabStudy là một nền tảng giúp người dùng học, quản lý, ghi nhớ và ôn tập từ vựng tiếng Anh thông qua nhiều phương pháp học tương tác.

Người dùng có thể:

- Học theo lộ trình từ vựng có sẵn.
- Tạo và quản lý bộ từ vựng cá nhân.
- Tra cứu và lưu từ vựng.
- Học bằng flashcard, quiz, listening, typing và ghép cặp.
- Ôn tập bằng thuật toán Spaced Repetition System (SRS).
- Theo dõi tiến độ, lịch sử học và streak.
- Tham gia bảng xếp hạng.
- Khám phá và sử dụng bộ từ vựng công khai do cộng đồng chia sẻ.
- Nhận hỗ trợ học tập bằng AI trong các phiên bản sau.

Sản phẩm được lấy cảm hứng từ các nền tảng học từ vựng hiện có, nhưng có nhận diện thương hiệu, thiết kế giao diện và trải nghiệm riêng.

## 1.2. Mục tiêu dài hạn

VocabStudy hướng đến một hệ sinh thái học tiếng Anh có thể sử dụng hằng ngày, thay vì chỉ cung cấp những trang tra cứu và lưu trữ từ vựng.

Hệ thống cần có khả năng mở rộng tính năng mà không phải xây dựng lại toàn bộ sản phẩm.

## 1.3. Nguyên tắc thiết kế

1. Giao diện hiện đại, dễ sử dụng, có tính thẩm mỹ và hoạt động tốt trên máy tính, máy tính bảng, điện thoại.
2. Các chế độ học phải mang lại giá trị học tập thực tế.
3. Tiến độ của người dùng được lưu trữ chính xác.
4. Mọi chức năng quan trọng phải có xử lý lỗi và trạng thái rõ ràng.
5. Ưu tiên tốc độ, tính ổn định, bảo mật và khả năng bảo trì.
6. Hệ thống được thiết kế để tích hợp AI bằng Python trong tương lai.

---

# 2. GIAO DIỆN VÀ ĐIỀU HƯỚNG

## 2.1. Main Layout

Website có hai thành phần điều hướng chính:

- Sidebar nằm bên trái.
- Header nằm phía trên.

Trên desktop, cả sidebar và header được giữ cố định khi người dùng cuộn nội dung hoặc chuyển giữa các trang chính.

Nội dung trang được hiển thị trong khu vực còn lại.

Trên điện thoại, sidebar được thu gọn thành menu có thể mở/đóng, bảo đảm nội dung vẫn dễ thao tác.

## 2.2. Sidebar

Thứ tự menu cố định:

1. Trang chủ
2. Lộ trình
3. Bộ từ vựng
4. Từ vựng
5. Học từ vựng
6. Xếp hạng

Mỗi mục có biểu tượng và tên tương ứng.

Yêu cầu:

- Mục hiện tại được làm nổi bật.
- Có hiệu ứng hover và chuyển trang.
- Không tải lại toàn bộ website khi chuyển giữa các trang nội bộ.
- Có trạng thái thu gọn/mở rộng trên màn hình nhỏ.
- Logo VocabStudy xuất hiện ở vị trí nổi bật.
- Có thể bổ sung tooltip khi sidebar được thu gọn.

## 2.3. Header

Phía bên phải header bao gồm:

**Streak**

Biểu tượng ngọn lửa hiển thị số ngày học liên tiếp. Khi nhấn vào, hiển thị thông tin về streak và lịch học gần đây.

**Theme selector**

Người dùng có thể chọn một trong bốn giao diện:

- Light: nền sáng.
- Cream: nền màu kem.
- Navy: giao diện xanh navy.
- Dark: giao diện đen/tối.

Lựa chọn theme được ghi nhớ khi người dùng tải lại trang. Nếu đã đăng nhập, có thể đồng bộ lựa chọn với tài khoản.

**Tài khoản**

Nếu chưa đăng nhập, hiển thị nút **Đăng nhập**.

Nếu đã đăng nhập, hiển thị avatar và tên người dùng.

Khi nhấn avatar sẽ mở dropdown với các mục:

- Hồ sơ cá nhân
- Đăng xuất

**Đề xuất bổ sung:** Sau này có thể thêm thông báo hệ thống vào header nếu sản phẩm thực sự cần.

## 2.4. Quy tắc UX chung

- Có loading state khi tải dữ liệu.
- Có empty state khi chưa có dữ liệu.
- Có thông báo thành công/thất bại khi thực hiện thao tác.
- Các hành động xóa quan trọng phải yêu cầu xác nhận.
- Các popup/modal có thể đóng bằng nút X và phím Escape.
- Website hỗ trợ điều hướng bằng bàn phím ở những khu vực phù hợp.
- Các màu sắc, biểu tượng và văn bản phải dễ đọc ở cả bốn theme.

---

# 3. TÀI KHOẢN NGƯỜI DÙNG

## 3.1. Đăng ký

Form đăng ký gồm:

- Tên hiển thị
- Email
- Mật khẩu
- Xác nhận mật khẩu

Quy trình:

1. Người dùng nhập thông tin.
2. Hệ thống kiểm tra dữ liệu.
3. Hệ thống gửi mã xác minh đến email.
4. Người dùng nhập mã.
5. Hệ thống xác minh mã.
6. Tài khoản được kích hoạt sau khi xác minh thành công.

Email đã đăng ký không được tạo tài khoản trùng.

Mã xác minh phải có thời hạn, giới hạn số lần nhập sai và giới hạn tần suất gửi lại.

## 3.2. Đăng nhập

Hỗ trợ hai phương thức:

- Email và mật khẩu.
- Google Sign-In.

Nếu email hoặc mật khẩu không chính xác, hiển thị thông báo phù hợp mà không tiết lộ thông tin nhạy cảm.

Sau khi đăng nhập, người dùng được đưa về trang phù hợp với luồng đang thực hiện.

## 3.3. Quên mật khẩu

Quy trình:

1. Người dùng chọn **Quên mật khẩu**.
2. Nhập email.
3. Hệ thống gửi mã xác minh nếu tài khoản đủ điều kiện.
4. Người dùng nhập mã.
5. Khi mã hợp lệ, người dùng được đặt mật khẩu mới.
6. Hệ thống xác nhận thay đổi thành công.

Hệ thống cần hạn chế việc suy đoán email nào đã đăng ký và ngăn lạm dụng chức năng gửi mã.

Mật khẩu không được lưu dưới dạng văn bản thuần.

## 3.4. Hồ sơ cá nhân

Khi nhấn **Hồ sơ cá nhân**, xuất hiện một khung thông tin nhỏ.

Thông tin hiển thị:

- Avatar
- Tên hiển thị
- Email
- Ngày tham gia: "Thành viên từ ..."
- Tổng số từ đã học
- Tổng số ngày học
- Streak hiện tại

Người dùng có thể:

- Thay đổi tên hiển thị.
- Thay đổi avatar.
- Xem thông tin tài khoản.
- Đóng khung hồ sơ.

Không hiển thị mật khẩu hoặc thông tin xác thực nhạy cảm.

**Đề xuất bổ sung:** Cho phép đổi mật khẩu, xóa tài khoản và xuất dữ liệu cá nhân qua phần quản lý tài khoản khi sản phẩm mở cho người dùng thật.

## 3.5. Phân quyền

Hệ thống có hai vai trò ban đầu:

**User:** Học tập và quản lý dữ liệu cá nhân.

**Admin:** Quản trị nội dung, lộ trình, tài khoản và các nội dung công khai.

Người dùng không được chỉnh sửa dữ liệu cá nhân của tài khoản khác.

---

# 4. TRANG CHỦ

## 4.1. Khu vực truy cập nhanh

Phần phía trên trang chủ có bốn khung chức năng:

**Thêm từ**

Chuyển sang trang Từ vựng, hỗ trợ thao tác thêm từ mới.

**Lộ trình**

Chuyển sang trang Lộ trình.

**Luyện tập**

Chuyển sang trang Học từ vựng.

**Cộng đồng**

Mở trang Facebook cộng đồng chính thức của VocabStudy bằng liên kết được cấu hình trong hệ thống.

Nếu chưa thiết lập trang Facebook, không hiển thị liên kết giả.

## 4.2. Khu vực giới thiệu

Phía dưới là một trang giới thiệu sinh động về VocabStudy.

Nội dung đề xuất:

- Giới thiệu phương pháp học.
- Những lợi ích nổi bật.
- Các chế độ học hiện có.
- Giới thiệu lộ trình từ vựng.
- Giới thiệu phương pháp SRS.
- Hướng dẫn bắt đầu.
- Nút kêu gọi đăng ký hoặc bắt đầu học.

## 4.3. Dashboard cá nhân

**Đề xuất bổ sung**

Khi người dùng đã đăng nhập, trang chủ có thể hiển thị thêm:

- Số từ cần ôn hôm nay.
- Số từ đã học.
- Streak hiện tại.
- Tiến độ học tuần này.
- Bộ từ đã học gần đây.
- Nút tiếp tục học.

Các thông tin này phải lấy từ dữ liệu học tập thật, không sử dụng số liệu giả.

---

# 5. LỘ TRÌNH HỌC

## 5.1. Danh sách lộ trình

Trang Lộ trình hiển thị những lộ trình học được quản trị viên tạo sẵn.

Ví dụ nội dung đề xuất:

- Từ vựng IELTS.
- Từ vựng TOEIC.
- Từ vựng tiếng Anh THPT.
- Từ vựng giao tiếp.
- Từ vựng theo trình độ CEFR.
- Từ vựng theo chủ đề.

Các tên trên là danh mục dự kiến; chỉ công bố lộ trình khi có dữ liệu học tập được biên soạn và kiểm tra.

Mỗi lộ trình gồm:

- Tên
- Ảnh đại diện
- Mô tả
- Số bộ từ vựng
- Tổng số từ
- Trình độ hoặc mục tiêu học tập
- Tiến độ của người dùng nếu đã bắt đầu

Có chức năng tìm kiếm, lọc và sắp xếp.

## 5.2. Chi tiết lộ trình

Khi click vào lộ trình, hệ thống hiển thị:

- Thông tin tổng quan.
- Danh sách bộ từ thuộc lộ trình.
- Thứ tự các bộ từ.
- Số lượng từ của từng bộ.
- Tiến độ học của người dùng.

Mỗi bộ từ có trạng thái:

- Chưa bắt đầu
- Đang học
- Đã hoàn thành mục tiêu học

Trạng thái được tính dựa trên dữ liệu học thật của từng người dùng.

## 5.3. Chi tiết bộ từ trong lộ trình

Khi click một bộ từ, hiển thị:

**Thông tin tổng quan**

- Tên bộ từ.
- Mô tả.
- Số lượng từ.
- Thứ tự trong lộ trình.
- Trạng thái học.
- Tiến độ cá nhân.

**Các chế độ học**

- Flashcard
- Quiz
- Listening
- Typing
- Ghép cặp

**Danh sách từ vựng**

Mỗi từ có thông tin tóm tắt và trạng thái học.

Người dùng có thể:

- Click một từ để xem thông tin chi tiết.
- Chọn nhiều từ cùng lúc.
- Chọn tất cả từ trong phạm vi đang hiển thị.
- Thêm các từ đã chọn vào bộ từ cá nhân.
- Tìm kiếm từ trong bộ.
- Sắp xếp theo thứ tự hoặc trạng thái học.

## 5.4. Thêm từ vào bộ cá nhân

Khi người dùng chọn **Thêm vào bộ từ của tôi**:

1. Mở modal chọn bộ từ cá nhân.
2. Hiển thị những bộ từ người dùng đã tạo.
3. Cho phép tạo bộ từ mới ngay trong modal.
4. Người dùng xác nhận.
5. Hệ thống lưu các liên kết từ với bộ từ được chọn.
6. Hiển thị thông báo kết quả.

Không tạo bản ghi trùng trong cùng một bộ từ nếu người dùng thêm lại một từ đã tồn tại.

**Lưu ý:** Việc thêm từ vào bộ cá nhân không được tự động xóa từ khỏi lộ trình gốc.

---

# 6. BỘ TỪ VỰNG

## 6.1. Mục đích

Trang Bộ từ vựng là nơi người dùng quản lý các bộ từ cá nhân và khám phá bộ từ công khai.

Trang chia thành những khu vực:

- Bộ từ của tôi.
- Bộ từ đã lưu.
- Khám phá bộ từ công khai.

## 6.2. Tạo bộ từ cá nhân

Người dùng có thể tạo bộ từ gồm:

- Tên
- Mô tả
- Ảnh bìa (không bắt buộc)
- Chế độ riêng tư hoặc công khai
- Danh sách từ vựng

Các chức năng:

- Tạo bộ từ.
- Đổi tên.
- Sửa mô tả.
- Thêm và xóa từ.
- Xóa bộ từ.
- Sao chép bộ từ.
- Tìm kiếm và sắp xếp.
- Bắt đầu học bộ từ.

## 6.3. Thư mục và bộ từ con

**Đề xuất bổ sung**

Cho phép người dùng tổ chức các bộ từ thành thư mục và bộ từ con.

Ví dụ:

IELTS Vocabulary → Academic Vocabulary → Education.

Cần giới hạn độ sâu hoặc áp dụng quy tắc cấu trúc rõ ràng để tránh việc lồng thư mục quá phức tạp.

## 6.4. Bộ từ công khai

Người dùng có thể chia sẻ bộ từ của mình cho người khác.

Trang khám phá hiển thị:

- Tên bộ từ.
- Ảnh bìa.
- Người tạo.
- Số từ.
- Mô tả.
- Số lượt lưu hoặc sử dụng (nếu được đo).
- Chức năng xem trước và lưu bộ từ.

Người dùng chỉ được chỉnh sửa bộ từ do mình sở hữu.

Bộ từ công khai phải có cơ chế báo cáo nội dung không phù hợp.

---

# 7. TỪ VỰNG

## 7.1. Mục đích

Trang Từ vựng là nơi người dùng tra cứu, thêm và quản lý những từ đã lưu vào kho từ vựng cá nhân.

Trang này khác với Bộ từ vựng:

- **Từ vựng:** Quản lý từng từ.
- **Bộ từ vựng:** Tổ chức nhiều từ thành nhóm để học.

## 7.2. Thông tin chi tiết một từ

Mỗi mục từ có thể bao gồm:

- Từ tiếng Anh.
- Phiên âm IPA.
- Loại từ.
- Nghĩa tiếng Việt.
- Định nghĩa tiếng Anh.
- Ví dụ sử dụng.
- Bản dịch ví dụ.
- Audio phát âm.
- Các nghĩa khác nhau nếu có.
- Từ đồng nghĩa.
- Từ trái nghĩa.
- Ghi chú cá nhân.
- Các bộ từ đang chứa từ này.
- Trạng thái học của người dùng.

Các dữ liệu không có nguồn đáng tin cậy không được tự hiển thị như thể đã được kiểm chứng.

## 7.3. Thêm từ mới

Người dùng có thể:

- Nhập từ tiếng Anh.
- Thêm nghĩa và ví dụ.
- Thêm ghi chú.
- Chọn bộ từ đích.
- Lưu vào kho cá nhân.

**Đề xuất bổ sung:** Cho phép tìm từ trong kho dữ liệu đã có trước khi tự nhập toàn bộ thông tin.

Sau khi tích hợp AI, hệ thống có thể hỗ trợ đề xuất nghĩa, ví dụ và giải thích nhưng cần cho phép người dùng kiểm tra, chỉnh sửa.

## 7.4. Quản lý danh sách

Cung cấp:

- Thanh tìm kiếm.
- Bộ lọc.
- Sắp xếp.
- Chọn nhiều từ.
- Thêm vào bộ từ.
- Xóa từ khỏi kho cá nhân.
- Xem chi tiết.
- Chỉnh sửa ghi chú và dữ liệu do bản thân tạo.

## 7.5. Nhập và xuất dữ liệu

**Đề xuất bổ sung**

Hỗ trợ import từ CSV theo định dạng được công bố và export từ vựng cá nhân.

Dữ liệu nhập cần được kiểm tra để phát hiện dòng lỗi, thiếu trường và nội dung trùng lặp.

---

# 8. HỌC TỪ VỰNG

## 8.1. Learning Hub

Trang Học từ vựng là trung tâm dành cho hoạt động học tập.

Hiển thị:

- Tiếp tục buổi học.
- Từ cần ôn hôm nay.
- Bộ từ đã học gần đây.
- Chọn bộ từ để học.
- Chọn chế độ học.
- Tiến độ.
- Lịch sử học.

Người dùng có thể bắt đầu học từ lộ trình, bộ từ cá nhân hoặc Learning Hub.

## 8.2. Flashcard

Mỗi thẻ gồm mặt trước và mặt sau.

Mặt trước mặc định:

- Từ tiếng Anh.
- Audio phát âm nếu có.

Mặt sau:

- Nghĩa tiếng Việt.
- Phiên âm.
- Loại từ.
- Ví dụ.
- Các thông tin bổ sung.

Người dùng có thể:

- Lật thẻ.
- Chuyển thẻ trước/sau.
- Nghe phát âm.
- Đánh dấu mức độ ghi nhớ.
- Theo dõi số thẻ đã học.

Các mức tự đánh giá có thể là:

- Chưa nhớ
- Khó
- Nhớ
- Dễ

Kết quả có thể được sử dụng để cập nhật lịch ôn theo SRS.

## 8.3. Quiz

Hình thức trắc nghiệm lựa chọn đáp án.

Ví dụ:

- Chọn nghĩa đúng.
- Chọn từ tiếng Anh phù hợp.
- Chọn từ phù hợp với câu.

Mỗi câu có một đáp án đúng theo dữ liệu bài học.

Yêu cầu:

- Đáp án được sắp xếp ngẫu nhiên.
- Không để lựa chọn bị trùng.
- Có phản hồi đúng/sai.
- Có hiển thị tiến độ.
- Có kết quả tổng kết.
- Có thể xem lại câu trả lời sai.

Bộ câu hỏi cần được tạo theo quy tắc hợp lệ, không tạo câu hỏi không có đáp án đúng.

## 8.4. Listening

Người dùng nghe audio và xác định từ tương ứng.

Có thể hỗ trợ:

- Nghe và chọn đáp án.
- Nghe và nhập từ.

Yêu cầu:

- Có nút phát lại.
- Có xử lý trường hợp audio không khả dụng.
- Không tự tiết lộ đáp án trước khi người dùng trả lời.
- Có kết quả sau khi hoàn thành.

## 8.5. Typing

Người dùng được cung cấp nghĩa hoặc gợi ý và nhập từ tiếng Anh.

Yêu cầu:

- Kiểm tra đáp án.
- Phân biệt lỗi chính tả và câu trả lời đúng.
- Xử lý khoảng trắng, chữ hoa và những biến thể được chấp nhận.
- Hiển thị đáp án chính xác sau khi trả lời.
- Cho phép tiếp tục sang câu tiếp theo.

Những đáp án thay thế chỉ được chấp nhận khi có quy tắc rõ ràng.

## 8.6. Ghép cặp

Màn hình hiển thị hai nhóm thẻ:

- Từ tiếng Anh.
- Nghĩa tiếng Việt.

Người dùng chọn cặp tương ứng.

Yêu cầu:

- Xáo trộn thứ tự.
- Phản hồi khi ghép đúng/sai.
- Ghi nhận thời gian hoàn thành.
- Có điểm tổng kết.
- Có thể chơi lại.

Tránh sinh một ván có nhiều đáp án mơ hồ hoặc trùng nghĩa khiến người dùng không thể xác định cặp đúng.

## 8.7. Màn hình tổng kết buổi học

Sau mỗi phiên học, hiển thị:

- Số câu đã làm.
- Số câu đúng/sai.
- Tỷ lệ chính xác.
- Thời gian học.
- Từ cần ôn lại.
- XP nhận được (nếu hệ thống XP được bật).
- Nút học lại.
- Nút quay về bộ từ.
- Nút tiếp tục học.

Một buổi học không được bị ghi thành nhiều lần hoàn thành chỉ vì người dùng refresh hoặc gửi lại request.

---

# 9. SPACED REPETITION SYSTEM (SRS)

## 9.1. Mục đích

Giúp người dùng ôn từ theo khoảng thời gian phù hợp thay vì học lại ngẫu nhiên.

## 9.2. Nguyên tắc hoạt động

Mỗi người dùng có tiến độ ghi nhớ riêng cho từng từ.

Hệ thống lưu các thông tin cần thiết như:

- Trạng thái ghi nhớ.
- Thời điểm ôn gần nhất.
- Thời điểm cần ôn tiếp theo.
- Số lần ôn.
- Lịch sử kết quả.

Có thể lựa chọn SM-2 hoặc một phương pháp SRS phù hợp làm thuật toán ban đầu.

## 9.3. Quy tắc quan trọng

- Tiến độ ghi nhớ thuộc về người dùng, không dùng chung giữa các tài khoản.
- Một từ xuất hiện trong nhiều bộ từ không được vô tình tạo các lịch ôn mâu thuẫn.
- Phải xác định chế độ nào cập nhật lịch SRS và chế độ nào chỉ phục vụ luyện tập.
- Việc gửi lại cùng một kết quả ôn không được tính thành hai lượt.
- Người dùng có thể xem danh sách từ đến hạn ôn.

**Đề xuất:** Sử dụng một lịch SRS thống nhất theo từng người dùng và từng mục từ chuẩn; bộ từ chỉ là cách tổ chức nội dung. Trường hợp người dùng tự tạo các mục từ khác nhau cần có quy tắc nhận diện và xử lý riêng.

---

# 10. THỐNG KÊ VÀ STREAK

## 10.1. Streak

Streak biểu diễn số ngày học hợp lệ liên tiếp.

Hệ thống cần định nghĩa:

- Hành động học nào được tính là hoàn thành một ngày.
- Cách tính ngày theo múi giờ đã chọn.
- Cách xử lý nếu người dùng học sau nửa đêm.
- Khi nào streak tăng hoặc bị ngắt.

**Đề xuất ban đầu:** Một ngày được tính khi người dùng hoàn thành ít nhất một hoạt động học hợp lệ. Ngày được tính theo múi giờ Asia/Ho_Chi_Minh trong giai đoạn đầu.

Không tăng streak bằng thao tác mở trang hoặc refresh.

## 10.2. Thống kê cá nhân

Hiển thị:

- Tổng số từ đang học.
- Tổng số từ đạt mức ghi nhớ mục tiêu.
- Số lượt ôn.
- Tỷ lệ trả lời đúng.
- Số ngày học.
- Streak hiện tại.
- Streak cao nhất.
- Lịch học theo ngày.
- Tiến độ theo bộ từ và lộ trình.

Các chỉ số cần có định nghĩa tính toán thống nhất để tránh hiển thị sai lệch giữa các trang.

---

# 11. XẾP HẠNG

## 11.1. Mục đích

Tạo động lực học thông qua cạnh tranh lành mạnh.

## 11.2. Bảng xếp hạng

Các bảng đề xuất:

- Xếp hạng tuần.
- Xếp hạng tháng.
- Xếp hạng tổng.

Thông tin hiển thị:

- Vị trí.
- Avatar.
- Tên người dùng.
- XP hoặc điểm xếp hạng.
- Vị trí của bản thân.

## 11.3. Cách tính điểm

**Đề xuất ban đầu:** Điểm dựa trên các hoạt động học hợp lệ như hoàn thành buổi học, trả lời đúng và ôn tập.

Cần có:

- Giới hạn điểm từ hoạt động lặp lại.
- Cơ chế ngăn spam request.
- Quy tắc xử lý điểm khi người dùng chơi lại một bài.
- Quy tắc reset bảng xếp hạng tuần/tháng.
- Quy tắc xử lý người dùng bằng điểm.

Người dùng có thể chọn không xuất hiện trên bảng xếp hạng công khai nếu triển khai tùy chọn quyền riêng tư.

---

# 12. GAMIFICATION

Gamification giúp người dùng có động lực học tập và ghi nhận những cột mốc tiến bộ.

## 12.1. XP (Experience Points)

Người dùng nhận XP khi hoàn thành các hoạt động học đủ điều kiện.

XP được sử dụng để:

- Tính cấp độ.
- Hiển thị tiến trình học tập.
- Tham gia bảng xếp hạng tuần, tháng và tổng.

Các hoạt động lặp lại phải có quy tắc giới hạn XP để ngăn việc cày điểm bằng thao tác không có giá trị học tập.

## 12.2. Level

Cấp độ người dùng được tính dựa trên tổng XP đã tích lũy.

Yêu cầu:

- Hiển thị cấp độ hiện tại và số XP còn thiếu để lên cấp tiếp theo.
- Ngưỡng XP cho từng cấp độ được hệ thống quy định và có thể điều chỉnh theo phiên bản.
- Kết quả tính cấp độ phải nhất quán trên hồ sơ, trang chủ và bảng xếp hạng.

## 12.3. Thành tích (Achievements)

Hệ thống ghi nhận các thành tích học tập và hiển thị huy hiệu tương ứng trong hồ sơ.

Ví dụ:

- Học ngày đầu tiên.
- Đạt streak 7 ngày.
- Hoàn thành bộ từ đầu tiên.
- Hoàn thành 100 lượt ôn.
- Đạt một mốc tiến bộ.

Mỗi thành tích cần có điều kiện mở khóa rõ ràng và không được mở khóa lặp lại ngoài ý muốn.

## 12.4. Streak và bảng xếp hạng

Gamification sử dụng thông tin streak và bảng xếp hạng đã được đặc tả tại Mục 10 và Mục 11, không tạo quy tắc tính riêng mâu thuẫn với các mục đó.

## 12.5. Nguyên tắc

- XP và việc mở khóa thành tích phải được tính và xác minh ở backend.
- Frontend không được tự gửi tổng XP hoặc cấp độ để hệ thống tin tưởng và lưu trực tiếp.
- Cần ngăn cộng XP trùng khi người dùng gửi lại request hoặc hoàn thành lại cùng một sự kiện học không đủ điều kiện.
- Các phép cập nhật XP và thành tích quan trọng cần bảo đảm tính nhất quán dữ liệu.
---

# 13. CỘNG ĐỒNG

## 13.1. Facebook Community

Tại trang chủ có nút Cộng đồng dẫn tới Facebook cộng đồng chính thức.

Đây là liên kết ngoài.

## 13.2. Cộng đồng trong VocabStudy

**Đề xuất bổ sung**

Hệ thống hỗ trợ:

- Công khai bộ từ vựng.
- Khám phá bộ từ được chia sẻ.
- Lưu bộ từ của người khác.
- Xem thông tin người tạo ở mức công khai.
- Báo cáo nội dung không phù hợp.

Các chức năng như bình luận, theo dõi người dùng hoặc nhắn tin chưa cần triển khai ban đầu.

---

# 14. QUẢN TRỊ HỆ THỐNG

**Đề xuất bổ sung — cần thiết khi sản phẩm có nội dung công khai và người dùng thật.**

Admin có trang quản trị riêng.

Các chức năng chính:

- Quản lý tài khoản.
- Quản lý lộ trình.
- Quản lý bộ từ chính thức.
- Quản lý dữ liệu từ vựng.
- Xem và xử lý báo cáo nội dung.
- Ẩn nội dung vi phạm.
- Xem thống kê sử dụng tổng hợp.
- Cấu hình liên kết cộng đồng.

Mọi API quản trị phải kiểm tra quyền truy cập ở backend.

---

# 15. TÍCH HỢP AI TRONG TƯƠNG LAI

AI không phải điều kiện để hoàn thành phiên bản đầu tiên của VocabStudy.

Sau giai đoạn học AI nền tảng, hệ thống sẽ tích hợp AI Service xây dựng bằng Python/FastAPI.

## 15.1. Những tính năng AI dự kiến

**AI giải thích từ vựng**

Giải thích ý nghĩa, cách dùng, ví dụ và phân biệt những từ dễ nhầm.

**AI tạo bộ từ vựng**

Người dùng nhập chủ đề, mục tiêu hoặc mô tả. Hệ thống đề xuất bộ từ và cho phép xem lại trước khi lưu.

**AI tạo câu hỏi**

Sinh bài luyện tập dựa trên bộ từ, có bước kiểm tra đáp án và chất lượng đầu ra.

**AI hỗ trợ Writing**

Người dùng viết đoạn văn hoặc bài luận. AI đưa phản hồi về ngữ pháp, từ vựng, tính rõ ràng và cách cải thiện.

**AI cá nhân hóa học tập**

Dựa trên tiến độ học và những từ thường sai để đề xuất nội dung cần luyện tập.

## 15.2. Nguyên tắc AI

- Không tin tuyệt đối vào nội dung AI tạo.
- Có kiểm tra định dạng và dữ liệu đầu ra.
- Có cơ chế xử lý lỗi và timeout.
- Theo dõi chi phí sử dụng model.
- Có giới hạn sử dụng phù hợp.
- Đánh giá chất lượng bằng dữ liệu kiểm thử.
- Người dùng có thể chỉnh sửa nội dung AI đề xuất khi phù hợp.

---

# 16. YÊU CẦU PHI CHỨC NĂNG

## 16.1. Hiệu năng

- Giao diện phải phản hồi tốt khi thao tác thường xuyên.
- Các danh sách lớn phải hỗ trợ phân trang hoặc tải theo từng phần.
- Hạn chế truy vấn dữ liệu không cần thiết.
- Có đo thời gian phản hồi API và khả năng phát hiện endpoint chậm.

## 16.2. Bảo mật

- Mật khẩu được hash bằng thuật toán phù hợp.
- Sử dụng HTTPS khi triển khai công khai.
- Có xác thực và kiểm tra phân quyền ở backend.
- Chống lạm dụng login, gửi mã OTP và API.
- Không lưu token hoặc thông tin nhạy cảm trong log công khai.
- Kiểm tra dữ liệu đầu vào.
- Hạn chế các lỗ hổng phổ biến như XSS và truy cập trái phép dữ liệu.
- Bảo vệ các thao tác thay đổi mật khẩu, email và xóa tài khoản.

## 16.3. Độ tin cậy

- Có xử lý lỗi toàn hệ thống.
- Có logging phù hợp.
- Có sao lưu dữ liệu.
- Có khả năng khôi phục sau sự cố.
- Có test cho các nghiệp vụ quan trọng.
- Các thao tác cập nhật tiến độ, XP và thành tích cần bảo đảm nhất quán dữ liệu.

## 16.4. Trải nghiệm

- Responsive.
- Hỗ trợ bàn phím khi phù hợp.
- Hỗ trợ bốn theme.
- Giao diện nhất quán.
- Trạng thái loading, empty và error rõ ràng.
- Các thao tác học tập không bị mất tiến độ một cách bất ngờ khi mạng lỗi.

## 16.5. Nội dung và quyền riêng tư

- Nội dung từ vựng phải có nguồn hợp lệ hoặc do người dùng tạo.
- Có cơ chế xóa dữ liệu cá nhân.
- Có chính sách quyền riêng tư.
- Có điều khoản sử dụng phù hợp trước khi mở sản phẩm công khai.
- Không sao chép trái phép nội dung, giao diện hay tài sản của nền tảng tham khảo.

---

# 17. KIẾN TRÚC CÔNG NGHỆ ĐỊNH HƯỚNG

## 17.1. Frontend

- Next.js
- React
- TypeScript
- Tailwind CSS

## 17.2. Backend chính

- NestJS
- TypeScript
- REST API
- Modular Monolith

## 17.3. Database

- PostgreSQL
- Prisma ORM

## 17.4. AI Service

Dự kiến tích hợp sau giai đoạn học AI:

- Python
- FastAPI
- LLM API và các model AI phù hợp

Backend chính giao tiếp với AI Service qua giao diện được xác định rõ. AI Service không mặc định được truy cập trực tiếp toàn bộ dữ liệu người dùng.

## 17.5. Công cụ phát triển

- Git/GitHub
- Docker
- Docker Compose
- Coding agents
- Cloud hosting

Tài liệu kiến trúc chi tiết, database schema và API specification sẽ được xây dựng riêng sau khi PRD được rà soát.

---

# 18. LỘ TRÌNH PHÁT TRIỂN SẢN PHẨM

## Phase 1 — Product Foundation

- Thiết kế giao diện.
- Sidebar và header.
- Bốn theme.
- Đăng ký, đăng nhập, Google Sign-In.
- Email verification, reset password.
- Hồ sơ cá nhân.
- Database và backend cơ bản.

## Phase 2 — Vocabulary & Learning Core

- Lộ trình và bộ từ chính thức.
- Bộ từ cá nhân.
- Kho từ vựng.
- Chi tiết từ.
- Thêm nhiều từ vào bộ từ.
- Flashcard.
- Quiz, Listening, Typing, Matching.
- Lưu lịch sử học.
- SRS.
- Thống kê cơ bản.

## Phase 3 — Community & Gamification

- Bộ từ công khai.
- Chia sẻ và lưu bộ từ.
- Bảng xếp hạng.
- XP, level và streak.
- Huy hiệu và thành tích học tập.
- Quản trị nội dung.

## Phase 4 — AI Integration

- Python AI Service.
- AI giải thích từ.
- AI tạo bộ từ.
- AI tạo bài tập.
- AI phản hồi Writing.
- Đánh giá chất lượng AI.
- Theo dõi chi phí và hiệu năng.

## Phase 5 — Product Improvement

- Tối ưu hiệu năng.
- Phân tích hành vi sử dụng theo chính sách quyền riêng tư.
- Nâng cao trải nghiệm học tập.
- Cải thiện tính năng theo phản hồi thực tế.
- Mở rộng nội dung và thiết bị được hỗ trợ.

**Lưu ý:** Các phase là thứ tự ưu tiên về sản phẩm, không phải cam kết mỗi phase hoàn thành trong một tuần. Việc học AI bảy tuần có thể diễn ra song song với các phase xây dựng website.

---

# 19. LUỒNG NGƯỜI DÙNG CHÍNH

## Flow A — Người dùng mới bắt đầu học

Truy cập VocabStudy → Đăng ký → Xác thực email → Chọn lộ trình → Chọn bộ từ → Chọn chế độ học → Hoàn thành buổi học → Xem kết quả → Lưu tiến độ.

## Flow B — Học từ bộ từ cá nhân

Đăng nhập → Bộ từ vựng → Tạo bộ từ → Thêm từ → Chọn chế độ học → Học → Xem kết quả và tiến độ.

## Flow C — Lưu từ từ lộ trình

Lộ trình → Bộ từ → Danh sách từ → Chọn một hoặc nhiều từ → Thêm vào bộ từ của tôi → Chọn bộ từ đích → Xác nhận → Lưu thành công.

## Flow D — Ôn tập hằng ngày

Đăng nhập → Xem số từ đến hạn → Bắt đầu ôn → Đánh giá mức độ ghi nhớ → Cập nhật lịch ôn → Hoàn thành → Cập nhật streak và thống kê khi đủ điều kiện.

## Flow E — Khám phá cộng đồng

Bộ từ vựng → Khám phá → Xem bộ từ công khai → Xem trước nội dung → Lưu hoặc sao chép vào thư viện cá nhân → Học bộ từ.

---

# 20. TIÊU CHÍ NGHIỆM THU

Một tính năng chỉ được xem là hoàn thành khi:

1. Giao diện đúng với yêu cầu thiết kế đã duyệt.
2. Các thao tác chính hoạt động đúng.
3. Dữ liệu được lưu và đọc lại chính xác.
4. Có kiểm tra quyền truy cập khi cần.
5. Có xử lý đầu vào không hợp lệ.
6. Có trạng thái loading, empty và error phù hợp.
7. Có kiểm thử những luồng nghiệp vụ quan trọng.
8. Hoạt động trên thiết bị mục tiêu.
9. Không làm hỏng các tính năng đã triển khai trước đó.
10. Có thể chạy lại bằng hướng dẫn được ghi trong repository.

### Tiêu chí nghiệm thu riêng của bản đầu tiên có thể thử nghiệm với người dùng

- Người dùng có thể đăng ký, xác thực và đăng nhập.
- Người dùng có thể tạo bộ từ.
- Người dùng có thể thêm từ vào bộ từ.
- Người dùng có thể bắt đầu học.
- Hoàn thành buổi học và xem kết quả.
- Tiến độ không bị mất sau khi đăng xuất rồi đăng nhập lại.
- Hệ thống ngăn tài khoản khác sửa dữ liệu không được phép.
- Có thể triển khai và truy cập qua Internet bằng kết nối bảo mật.

---

# 21. CÁC ĐIỂM CẦN CHỐT TRONG BẢN THIẾT KẾ TIẾP THEO

Những nội dung chưa được người tạo sản phẩm xác nhận, hiện dùng phương án đề xuất:

| Vấn đề | Phương án đề xuất |
|---|---|
| Người chưa đăng nhập | Được xem trang chủ, lộ trình và nội dung công khai; cần đăng nhập để lưu tiến độ |
| Cấu trúc bộ từ | Hỗ trợ deck và thư mục, thiết kế để có thể mở rộng sub-deck |
| Tiến độ một từ trong nhiều deck | Dùng tiến độ ghi nhớ thống nhất theo tài khoản và mục từ |
| Thuật toán SRS | Bắt đầu bằng SM-2, đánh giá rồi điều chỉnh |
| Xếp hạng | Dùng XP từ hoạt động hợp lệ, giới hạn spam |
| Community | Bắt đầu từ chia sẻ bộ từ; chưa cần mạng xã hội đầy đủ |
| AI | Phát triển sau nền tảng học tập cốt lõi |
| Nguồn nội dung từ vựng | Nội dung tự biên soạn, có quyền sử dụng hoặc do người dùng đóng góp |
| Múi giờ streak | Asia/Ho_Chi_Minh ở giai đoạn đầu |

---

# 22. KẾT LUẬN

VocabStudy được định hướng trở thành một nền tảng học từ vựng tiếng Anh có trải nghiệm học tập đa dạng, dữ liệu người dùng được quản lý an toàn và có khả năng mở rộng AI.

Sản phẩm được phát triển từng giai đoạn nhằm bảo đảm chất lượng, nhưng kiến trúc và thiết kế phải tính đến những yêu cầu dài hạn.

**Nguyên tắc cốt lõi: Xây sản phẩm có thể sử dụng thực tế, không chỉ xây giao diện trình diễn.**