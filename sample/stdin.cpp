#include <iostream>

int main() {
    int value;

    std::cout << "Number: ";
    if (!(std::cin >> value)) {
        std::cerr << "Expected an integer.\n";
        return 1;
    }

    std::cout << "Value: " << value << '\n';
    return 0;
}
